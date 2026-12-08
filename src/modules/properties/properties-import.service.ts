import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import {
  buildCsvTemplate,
  type CsvColumn,
  type CsvRowError,
  CsvValidationException,
  parseCsv,
  validateCsvRows,
} from '../../shared/csv';
import { chunked } from '../../utils/chunked';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { PropertyMonthlyFeeRowDto } from './dto/property.dto';
import { Property } from './entities/property.entity';
import type { ImportResultView } from './properties.views';
import { propertyKey } from './property-key';
import type { UnitLocationCsv } from './unit-location/unit-location-csv';
import { UnitLocationSchemes } from './unit-location/unit-location-schemes';

const MONTHLY_FEE_COLUMN: CsvColumn = {
  key: 'expensa_comun',
  required: false,
  description:
    'Opcional. Expensa común mensual en pesos, sin decimales (p. ej. 350000 o 350.000); vacío conserva el valor actual.',
};

const LOCATION_PURPOSE = 'tal como está en la estructura del conjunto';

const columnsOf = (location: UnitLocationCsv): CsvColumn[] => [
  ...location.columns(LOCATION_PURPOSE),
  MONTHLY_FEE_COLUMN,
];

/**
 * Carga masiva de la expensa común: cada fila debe ser una unidad de la estructura
 * del conjunto (no se crean inmuebles). Todo o nada, en una transacción.
 */
@Injectable()
export class PropertiesImportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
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
      dto: PropertyMonthlyFeeRowDto,
      columns: { ...location.mapping, monthlyFee: MONTHLY_FEE_COLUMN.key },
    });
    const { valid, errors } = location.normalize(validated.valid, {
      unique: true,
    });
    errors.unshift(...validated.errors);
    if (errors.length > 0) throw new CsvValidationException(errors);

    return this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(Property);
      const existing = await repository.findBy({
        tenantId,
        unit: In([...new Set(valid.map(({ value }) => value.unit))]),
      });
      const byKey = new Map(existing.map((p) => [propertyKey(p), p]));

      const outsideStructure: CsvRowError[] = valid
        .filter(({ value }) => !byKey.has(propertyKey(value)))
        .map(({ line, value }) => location.outsideStructure(line, value));
      if (outsideStructure.length > 0) {
        throw new CsvValidationException(outsideStructure);
      }

      // La celda vacía (o la columna ausente) conserva la expensa actual.
      const updates = valid.flatMap(({ value: { monthlyFee, ...unit } }) =>
        monthlyFee === undefined || monthlyFee === null
          ? []
          : [{ ...byKey.get(propertyKey(unit))!, monthlyFee }],
      );
      for (const chunk of chunked(updates)) await repository.save(chunk);

      const result = { created: 0, updated: updates.length };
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
