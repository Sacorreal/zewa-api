import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import {
  buildCsvTemplate,
  type CsvColumn,
  type CsvRowError,
  CsvValidationException,
  parseCsv,
  validateCsvRows,
  type ValidatedCsvRow,
} from '../../shared/csv';
import { chunked } from '../../utils/chunked';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { PropertyDto } from './dto/property.dto';
import { Property } from './entities/property.entity';
import type { ImportResultView } from './properties.views';
import { propertyKey } from './property-key';

type PropertyColumn = 'torre' | 'apartamento' | 'coeficiente';

export const PROPERTY_CSV_COLUMNS: readonly CsvColumn<PropertyColumn>[] = [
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
  {
    key: 'coeficiente',
    required: true,
    description:
      'Coeficiente de copropiedad en porcentaje, con coma o punto decimal (p. ej. 0,4523).',
  },
];

/**
 * Carga masiva de inmuebles: valida el archivo completo y, si no hay errores,
 * crea los nuevos y actualiza el coeficiente de los existentes en una transacción.
 */
@Injectable()
export class PropertiesImportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  template(): Buffer {
    return buildCsvTemplate(PROPERTY_CSV_COLUMNS);
  }

  async import(
    tenantId: string,
    content: Buffer,
    actor: AuditActor,
  ): Promise<ImportResultView> {
    const rows = parseCsv(content, PROPERTY_CSV_COLUMNS);
    const { valid, errors } = validateCsvRows(rows, {
      dto: PropertyDto,
      columns: {
        tower: 'torre',
        unit: 'apartamento',
        coefficient: 'coeficiente',
      },
    });
    errors.push(...duplicatedRows(valid));
    if (errors.length > 0) throw new CsvValidationException(errors);

    const properties = valid.map(({ value }) => value);
    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(Property);
      const existing = await repository.findBy({
        tenantId,
        tower: In([...new Set(properties.map(({ tower }) => tower))]),
      });
      const existingKeys = new Set(existing.map(propertyKey));

      for (const chunk of chunked(properties)) {
        await repository
          .createQueryBuilder()
          .insert()
          .values(chunk.map((property) => ({ tenantId, ...property })))
          .orUpdate(
            ['coefficient', 'updated_at'],
            ['tenant_id', 'tower', 'unit'],
          )
          .execute();
      }

      const updated = properties.filter((property) =>
        existingKeys.has(propertyKey(property)),
      ).length;
      const result = { created: properties.length - updated, updated };
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.PropertiesImported,
          entityType: AuditEntityType.Property,
          newValues: { ...result },
          meta: actor.meta,
        },
        manager,
      );
      return result;
    });
  }
}

function duplicatedRows(rows: ValidatedCsvRow<PropertyDto>[]): CsvRowError[] {
  const firstLineByKey = new Map<string, number>();
  const errors: CsvRowError[] = [];
  for (const { line, value } of rows) {
    const key = propertyKey(value);
    const firstLine = firstLineByKey.get(key);
    if (firstLine === undefined) {
      firstLineByKey.set(key, line);
    } else {
      errors.push({
        line,
        column: 'apartamento',
        message: `El inmueble ${value.tower} - ${value.unit} ya aparece en la fila ${firstLine}.`,
      });
    }
  }
  return errors;
}
