import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, Repository } from 'typeorm';
import {
  buildCsvTemplate,
  CsvValidationException,
  parseCsv,
  validateCsvRows,
} from '../../shared/csv';
import { isForeignKeyViolation } from '../../shared/database/postgres-errors';
import { chunked } from '../../utils/chunked';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { formatUnitLocation } from '../tenants/unit-location-scheme';
import { ParkingSlotRowDto, PropertyStructureRowDto } from './dto/property.dto';
import { PropertyParking } from './entities/property-parking.entity';
import { PropertyOccupant } from './entities/property-occupant.entity';
import { Property } from './entities/property.entity';
import { PropertiesQueryService } from './properties-query.service';
import type {
  ImportResultView,
  UnitSectionView,
  UnitStructureView,
} from './properties.views';
import { compareByProperty, propertyKey } from './property-key';
import {
  type ParkingCells,
  parkingsOfRow,
  sameParkings,
  unitValueChanges,
  StructureCsv,
  type StructureLayout,
  type StructureParking,
  type StructureUnit,
} from './structure-unit';
import { UnitLocationSchemes } from './unit-location/unit-location-schemes';

/**
 * Estructura del conjunto (agrupaciones y unidades, nombradas según su
 * esquema de ubicación): única fuente de verdad de esos valores. La escribe
 * solo el SUPERADMIN; cada unidad es un inmueble.
 */
@Injectable()
export class PropertyStructureService {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly queries: PropertiesQueryService,
    private readonly schemes: UnitLocationSchemes,
  ) {}

  template(layout: StructureLayout): Buffer {
    return buildCsvTemplate(new StructureCsv(layout).columns());
  }

  /**
   * Valida el CSV completo (todo o nada) y devuelve las unidades normalizadas
   * con su coeficiente y sus parqueaderos (número y coeficiente), opcionales.
   */
  parse(content: Buffer, layout: StructureLayout): StructureUnit[] {
    const csv = new StructureCsv(layout);
    const rows = parseCsv(content, csv.columns());
    const validated = validateCsvRows(rows, {
      dto: PropertyStructureRowDto,
      columns: {
        ...csv.location.mapping,
        coefficient: csv.coefficientColumn,
        monthlyFee: csv.monthlyFeeColumn,
      },
    });
    const slots = csv.parkingColumns.map((columns) => {
      const result = validateCsvRows(rows, {
        dto: ParkingSlotRowDto,
        columns: { number: columns.number, coefficient: columns.coefficient },
      });
      const cellsByLine = new Map<number, ParkingCells>(
        result.valid.map(({ line, value }) => [
          line,
          {
            number: value.number ?? null,
            coefficient: value.coefficient ?? null,
          },
        ]),
      );
      return { columns, cellsByLine, errors: result.errors };
    });
    const { valid, errors } = csv.location.normalize(validated.valid, {
      unique: true,
    });
    errors.push(...validated.errors, ...slots.flatMap((slot) => slot.errors));

    const units = valid.map(({ line, value }): StructureUnit => {
      const row = parkingsOfRow(
        line,
        slots.flatMap(({ columns, cellsByLine }) => {
          const cells = cellsByLine.get(line);
          return cells ? [{ columns, cells }] : [];
        }),
      );
      errors.push(...row.errors);
      return {
        section: value.section,
        unit: value.unit,
        coefficient: value.coefficient ?? null,
        monthlyFee: value.monthlyFee ?? null,
        parkings: row.parkings,
      };
    });
    if (errors.length > 0) {
      throw new CsvValidationException(
        errors.sort((a, b) => (a.line ?? 0) - (b.line ?? 0)),
      );
    }
    return units;
  }

  /**
   * Agrega las unidades que falten y completa las existentes: coeficiente y
   * expensa común con las celdas que traigan valor y, si la fila trae parqueaderos, estos
   * reemplazan los de la unidad (sin parqueaderos en la fila, se conservan).
   */
  async register(
    tenantId: string,
    units: readonly StructureUnit[],
    actor: AuditActor,
    manager: EntityManager,
  ): Promise<ImportResultView> {
    const properties = manager.getRepository(Property);
    const parkings = manager.getRepository(PropertyParking);
    const existing = await properties.find({
      select: {
        id: true,
        section: true,
        unit: true,
        coefficient: true,
        monthlyFee: true,
      },
      where: {
        tenantId,
        unit: In([...new Set(units.map(({ unit }) => unit))]),
      },
    });
    const byKey = new Map(existing.map((p) => [propertyKey(p), p]));
    const currentParkings = await this.parkingsOf(
      existing.map(({ id }) => id),
      manager,
    );

    const idByKey = new Map<string, string>();
    for (const chunk of chunked(
      units.filter((unit) => !byKey.has(propertyKey(unit))),
    )) {
      const result = await properties
        .createQueryBuilder()
        .insert()
        .values(
          chunk.map(({ section, unit, coefficient, monthlyFee }) => ({
            tenantId,
            section,
            unit,
            coefficient,
            monthlyFee,
          })),
        )
        .orIgnore()
        .returning(['id', 'section', 'unit'])
        .execute();
      for (const row of result.raw as Pick<
        Property,
        'id' | 'section' | 'unit'
      >[]) {
        idByKey.set(propertyKey(row), row.id);
      }
    }

    const newParkings: Partial<PropertyParking>[] = [];
    const replaced: string[] = [];
    let updated = 0;
    for (const unit of units) {
      const createdId = idByKey.get(propertyKey(unit));
      const current = byKey.get(propertyKey(unit));
      const propertyId = createdId ?? current?.id;
      if (!propertyId) continue;
      const toParkingRows = () =>
        newParkings.push(
          ...unit.parkings.map((parking) => ({
            tenantId,
            propertyId,
            ...parking,
          })),
        );
      if (createdId) {
        toParkingRows();
        continue;
      }
      let changed = false;
      const values = unitValueChanges(unit, current!);
      if (values) {
        await properties.update({ id: propertyId, tenantId }, values);
        changed = true;
      }
      const before = currentParkings.get(propertyId) ?? [];
      if (unit.parkings.length > 0 && !sameParkings(before, unit.parkings)) {
        replaced.push(propertyId);
        toParkingRows();
        changed = true;
      }
      if (changed) updated += 1;
    }
    for (const chunk of chunked(replaced)) {
      await parkings.delete({ tenantId, propertyId: In(chunk) });
    }
    for (const chunk of chunked(newParkings)) await parkings.insert(chunk);

    const outcome = { created: idByKey.size, updated };
    await this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId,
        action: AuditAction.PropertyStructureImported,
        entityType: AuditEntityType.Property,
        newValues: {
          received: units.length,
          ...outcome,
          parkings: newParkings.length,
        },
        meta: actor.meta,
      },
      manager,
    );
    return outcome;
  }

  /** Posición más alta de parqueadero en uso: bajar el máximo por unidad de ahí dejaría datos fuera del CSV. */
  async highestParkingPosition(tenantId: string): Promise<number> {
    const row = await this.dataSource
      .getRepository(PropertyParking)
      .createQueryBuilder('parking')
      .select('COALESCE(MAX(parking.position), 0)::int', 'highest')
      .where('parking.tenant_id = :tenantId', { tenantId })
      .getRawOne<{ highest: number }>();
    return row?.highest ?? 0;
  }

  async importCsv(
    tenantId: string,
    content: Buffer,
    actor: AuditActor,
  ): Promise<ImportResultView> {
    const units = this.parse(content, await this.schemes.layoutOf(tenantId));
    return this.dataSource.transaction((manager) =>
      this.register(tenantId, units, actor, manager),
    );
  }

  hasUnits(tenantId: string): Promise<boolean> {
    return this.properties.existsBy({ tenantId });
  }

  /** Esquema y unidades por agrupación, en orden natural (alimenta los selects de la UI). */
  async structureOf(tenantId: string): Promise<UnitStructureView> {
    const [scheme, properties] = await Promise.all([
      this.schemes.of(tenantId),
      this.properties.find({
        select: { id: true, section: true, unit: true },
        where: { tenantId },
      }),
    ]);
    const sections = new Map<string | null, UnitSectionView>();
    for (const { id, section, unit } of properties.sort(compareByProperty)) {
      const entry = sections.get(section) ?? { section, units: [] };
      entry.units.push({ id, unit });
      sections.set(section, entry);
    }
    return { scheme, sections: [...sections.values()] };
  }

  /** Retira una unidad sin personas ni poderes registrados. */
  async remove(
    tenantId: string,
    propertyId: string,
    actor: AuditActor,
  ): Promise<void> {
    try {
      await this.dataSource.transaction(async (manager) => {
        const property = await this.queries.findOrFail(
          tenantId,
          propertyId,
          manager,
        );
        const hasOccupants = await manager
          .getRepository(PropertyOccupant)
          .existsBy({ propertyId: property.id });
        if (hasOccupants) {
          const scheme = await this.schemes.of(tenantId, manager);
          throw new ConflictException(
            `${formatUnitLocation(scheme, property)} tiene personas registradas en el censo; no se puede retirar.`,
          );
        }
        await manager.getRepository(Property).delete(property.id);
        await this.audit.record(
          {
            actorUserId: actor.actorUserId,
            tenantId,
            action: AuditAction.PropertyDeleted,
            entityType: AuditEntityType.Property,
            entityId: property.id,
            previousValues: { section: property.section, unit: property.unit },
            meta: actor.meta,
          },
          manager,
        );
      });
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new ConflictException(
          'La unidad tiene poderes de asamblea registrados; no se puede retirar.',
        );
      }
      throw error;
    }
  }

  private async parkingsOf(
    propertyIds: readonly string[],
    manager: EntityManager,
  ): Promise<Map<string, StructureParking[]>> {
    const byProperty = new Map<string, StructureParking[]>();
    for (const chunk of chunked([...propertyIds])) {
      const rows = await manager.getRepository(PropertyParking).find({
        select: {
          propertyId: true,
          position: true,
          number: true,
          coefficient: true,
        },
        where: { propertyId: In(chunk) },
      });
      for (const { propertyId, position, number, coefficient } of rows) {
        const list = byProperty.get(propertyId) ?? [];
        list.push({ position, number, coefficient });
        byProperty.set(propertyId, list);
      }
    }
    return byProperty;
  }
}
