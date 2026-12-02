import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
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
import {
  formatUnitLocation,
  type UnitLocationScheme,
} from '../tenants/unit-location-scheme';
import { PropertyUnitDto } from './dto/property.dto';
import { PropertyOccupant } from './entities/property-occupant.entity';
import { Property } from './entities/property.entity';
import { PropertiesQueryService } from './properties-query.service';
import type {
  ImportResultView,
  UnitSectionView,
  UnitStructureView,
} from './properties.views';
import { compareByProperty, type PropertyUnit } from './property-key';
import { UnitLocationCsv } from './unit-location/unit-location-csv';
import { UnitLocationSchemes } from './unit-location/unit-location-schemes';

const STRUCTURE_PURPOSE = 'de la unidad (p. ej. 1, A o 101)';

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

  template(scheme: UnitLocationScheme): Buffer {
    return buildCsvTemplate(
      new UnitLocationCsv(scheme).columns(STRUCTURE_PURPOSE),
    );
  }

  /** Valida el CSV completo (todo o nada) y devuelve las unidades normalizadas. */
  parse(content: Buffer, scheme: UnitLocationScheme): PropertyUnit[] {
    const location = new UnitLocationCsv(scheme);
    const rows = parseCsv(content, location.columns(STRUCTURE_PURPOSE));
    const validated = validateCsvRows(rows, {
      dto: PropertyUnitDto,
      columns: location.mapping,
    });
    const { valid, errors } = location.normalize(validated.valid, {
      unique: true,
    });
    errors.unshift(...validated.errors);
    if (errors.length > 0) throw new CsvValidationException(errors);
    return valid.map(({ value: { section, unit } }) => ({ section, unit }));
  }

  /** Agrega las unidades que falten; las que ya existen se conservan como están. */
  async register(
    tenantId: string,
    units: readonly PropertyUnit[],
    actor: AuditActor,
    manager: EntityManager,
  ): Promise<ImportResultView> {
    let created = 0;
    for (const chunk of chunked([...units])) {
      const result = await manager
        .getRepository(Property)
        .createQueryBuilder()
        .insert()
        .values(chunk.map((unit) => ({ tenantId, ...unit })))
        .orIgnore()
        .returning('id')
        .execute();
      created += (result.raw as unknown[]).length;
    }
    const outcome = { created, updated: 0 };
    await this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId,
        action: AuditAction.PropertyStructureImported,
        entityType: AuditEntityType.Property,
        newValues: { received: units.length, created },
        meta: actor.meta,
      },
      manager,
    );
    return outcome;
  }

  async importCsv(
    tenantId: string,
    content: Buffer,
    actor: AuditActor,
  ): Promise<ImportResultView> {
    const units = this.parse(content, await this.schemes.of(tenantId));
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
}
