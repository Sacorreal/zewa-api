import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import {
  buildCsvTemplate,
  type CsvColumn,
  CsvValidationException,
  parseCsv,
  validateCsvRows,
} from '../../shared/csv';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import {
  PropertyOccupant,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import {
  Property,
  type PropertyOccupancy,
} from '../properties/entities/property.entity';
import { propertyKey } from '../properties/property-key';
import type { UnitLocationCsv } from '../properties/unit-location/unit-location-csv';
import { UnitLocationSchemes } from '../properties/unit-location/unit-location-schemes';
import type { ImportResultView } from '../properties/properties.views';
import { UsersService } from '../users/users.service';
import {
  type CensusImportContext,
  planCensusImport,
} from './census-import.plan';
import { CensusWriter } from './census-writer';
import { CensusRowDto } from './dto/occupant.dto';

type CensusColumn =
  | 'relacion'
  | 'nombres'
  | 'apellidos'
  | 'tipo_documento'
  | 'numero_documento'
  | 'telefono'
  | 'correo'
  | 'ocupacion';

/** Columnas de la persona; las de ubicación salen del esquema del conjunto. */
const PERSON_CSV_COLUMNS: readonly CsvColumn<CensusColumn>[] = [
  {
    key: 'relacion',
    required: true,
    description: 'PROPIETARIO o ARRENDATARIO.',
  },
  { key: 'nombres', required: true, description: 'Nombres de la persona.' },
  { key: 'apellidos', required: true, description: 'Apellidos de la persona.' },
  {
    key: 'tipo_documento',
    required: false,
    description: 'CC, CE, TI, PA, PPT o NIT (obligatorio si hay número).',
  },
  {
    key: 'numero_documento',
    required: false,
    description: 'Número del documento, sin puntos.',
  },
  { key: 'telefono', required: false, description: 'Teléfono de contacto.' },
  {
    key: 'correo',
    required: true,
    description:
      'Correo electrónico; con él la persona confirmará su relación.',
  },
  {
    key: 'ocupacion',
    required: false,
    description:
      'PROPIETARIO, ARRENDATARIO o DESOCUPADO: quién habita el inmueble.',
  },
];

const PERSON_ROW_COLUMNS: Record<
  Exclude<keyof CensusRowDto, 'section' | 'unit'>,
  CensusColumn
> = {
  relation: 'relacion',
  firstName: 'nombres',
  lastName: 'apellidos',
  documentType: 'tipo_documento',
  documentNumber: 'numero_documento',
  phone: 'telefono',
  email: 'correo',
  occupancy: 'ocupacion',
};

/**
 * Carga masiva del censo: valida el archivo completo contra los inmuebles del
 * conjunto y, si no hay errores, registra a todas las personas en PENDING y
 * fija la ocupación de cada inmueble en una transacción.
 */
@Injectable()
export class CensusImportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly writer: CensusWriter,
    private readonly schemes: UnitLocationSchemes,
  ) {}

  async template(tenantId: string): Promise<Buffer> {
    return buildCsvTemplate(columnsOf(await this.schemes.csvOf(tenantId)));
  }

  async import(
    tenantId: string,
    content: Buffer,
    actor: AuditActor,
  ): Promise<ImportResultView> {
    const location = await this.schemes.csvOf(tenantId);
    const rows = parseCsv(content, columnsOf(location));
    const validated = validateCsvRows(rows, {
      dto: CensusRowDto,
      columns: { ...location.mapping, ...PERSON_ROW_COLUMNS },
    });
    const { valid, errors } = location.normalize(validated.valid, {
      unique: false,
    });
    errors.unshift(...validated.errors);
    const { plan, errors: planErrors } = planCensusImport(
      valid,
      await this.loadContext(
        tenantId,
        location,
        valid.map(({ value }) => value.email),
      ),
    );
    errors.push(...planErrors);
    if (errors.length > 0) {
      errors.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
      throw new CsvValidationException(errors);
    }

    return this.dataSource.transaction(async (manager) => {
      const occupants = manager.getRepository(PropertyOccupant);
      const before = await occupants.countBy({ tenantId });

      for (const [occupancy, propertyIds] of groupByOccupancy(plan.occupancy)) {
        await manager
          .getRepository(Property)
          .update({ tenantId, id: In(propertyIds) }, { occupancy });
      }
      await this.writer.register(tenantId, plan.entries, actor, manager);

      const created = (await occupants.countBy({ tenantId })) - before;
      const result = { created, updated: plan.entries.length - created };
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.CensusImported,
          entityType: AuditEntityType.PropertyOccupant,
          newValues: { ...result, properties: plan.occupancy.size },
          meta: actor.meta,
        },
        manager,
      );
      return result;
    });
  }

  private async loadContext(
    tenantId: string,
    location: UnitLocationCsv,
    emails: string[],
  ): Promise<CensusImportContext> {
    const properties = await this.dataSource
      .getRepository(Property)
      .findBy({ tenantId });
    const lessees = await this.dataSource
      .getRepository(PropertyOccupant)
      .createQueryBuilder('occupant')
      .select('DISTINCT occupant.property_id', 'propertyId')
      .where('occupant.tenant_id = :tenantId', { tenantId })
      .andWhere('occupant.relation = :relation', {
        relation: PropertyRelation.Lessee,
      })
      .getRawMany<{ propertyId: string }>();

    return {
      properties: new Map(properties.map((p) => [propertyKey(p), p])),
      location,
      platformEmails: await this.users.findPlatformUserEmails(emails),
      propertiesWithLessees: new Set(
        lessees.map(({ propertyId }) => propertyId),
      ),
    };
  }
}

const columnsOf = (location: UnitLocationCsv): CsvColumn[] => [
  ...location.columns('del inmueble, como está en la estructura del conjunto'),
  ...PERSON_CSV_COLUMNS,
];

function groupByOccupancy(
  occupancy: ReadonlyMap<string, PropertyOccupancy>,
): Map<PropertyOccupancy, string[]> {
  const groups = new Map<PropertyOccupancy, string[]>();
  for (const [propertyId, value] of occupancy) {
    groups.set(value, [...(groups.get(value) ?? []), propertyId]);
  }
  return groups;
}
