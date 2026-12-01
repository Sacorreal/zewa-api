import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import {
  buildCsvTemplate,
  type CsvColumn,
  CsvValidationException,
  parseCsv,
  validateCsvRows,
} from '../../shared/csv';
import { isForeignKeyViolation } from '../../shared/database/postgres-errors';
import { chunked } from '../../utils/chunked';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { PropertyUnitDto } from './dto/property.dto';
import { PropertyOccupant } from './entities/property-occupant.entity';
import { Property } from './entities/property.entity';
import { PropertiesQueryService } from './properties-query.service';
import type { ImportResultView, TowerView } from './properties.views';
import {
  compareByProperty,
  duplicatedPropertyRows,
  propertyLabel,
  type PropertyUnit,
} from './property-key';

type StructureColumn = 'torre' | 'apartamento';

export const STRUCTURE_CSV_COLUMNS: readonly CsvColumn<StructureColumn>[] = [
  {
    key: 'torre',
    required: true,
    description: 'Torre, bloque o interior (p. ej. 1, A o Torre 3).',
  },
  {
    key: 'apartamento',
    required: true,
    description: 'Número del apartamento o de la casa.',
  },
];

/**
 * Estructura del conjunto (torres y apartamentos): única fuente de verdad de
 * esos valores. La escribe solo el SUPERADMIN; cada unidad es un inmueble.
 */
@Injectable()
export class PropertyStructureService {
  constructor(
    @InjectRepository(Property)
    private readonly properties: Repository<Property>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly queries: PropertiesQueryService,
  ) {}

  template(): Buffer {
    return buildCsvTemplate(STRUCTURE_CSV_COLUMNS);
  }

  /** Valida el CSV completo (todo o nada) y devuelve las unidades normalizadas. */
  parse(content: Buffer): PropertyUnit[] {
    const rows = parseCsv(content, STRUCTURE_CSV_COLUMNS);
    const { valid, errors } = validateCsvRows(rows, {
      dto: PropertyUnitDto,
      columns: { tower: 'torre', unit: 'apartamento' },
    });
    errors.push(...duplicatedPropertyRows(valid));
    if (errors.length > 0) throw new CsvValidationException(errors);
    return valid.map(({ value: { tower, unit } }) => ({ tower, unit }));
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

  importCsv(
    tenantId: string,
    content: Buffer,
    actor: AuditActor,
  ): Promise<ImportResultView> {
    const units = this.parse(content);
    return this.dataSource.transaction((manager) =>
      this.register(tenantId, units, actor, manager),
    );
  }

  /** Torres con sus apartamentos, en orden natural (alimenta los selects de la UI). */
  async towers(tenantId: string): Promise<TowerView[]> {
    const properties = await this.properties.find({
      select: { id: true, tower: true, unit: true },
      where: { tenantId },
    });
    const towers = new Map<string, TowerView>();
    for (const { id, tower, unit } of properties.sort(compareByProperty)) {
      const entry = towers.get(tower) ?? { tower, units: [] };
      entry.units.push({ id, unit });
      towers.set(tower, entry);
    }
    return [...towers.values()];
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
          throw new ConflictException(
            `${propertyLabel(property)} tiene personas registradas en el censo; no se puede retirar.`,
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
            previousValues: { tower: property.tower, unit: property.unit },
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
