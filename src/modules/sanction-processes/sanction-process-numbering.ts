import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { SanctionProcessType } from './entities/sanction-process.entity';
import { sanctionYear } from './sanction-process-code';
import type { SanctionNumberingView } from './sanction-processes.views';

interface SequenceRow {
  type: SanctionProcessType;
  last_number: number;
}

/**
 * Único dueño del consecutivo por conjunto, tipo y año. Las asignaciones son
 * un upsert atómico sobre la fila del contador: las solicitudes concurrentes
 * se serializan en su bloqueo y nunca obtienen el mismo número.
 */
@Injectable()
export class SanctionProcessNumbering {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** Asigna el siguiente consecutivo dentro de la transacción del alta. */
  async next(
    manager: EntityManager,
    tenantId: string,
    type: SanctionProcessType,
    year: number,
  ): Promise<number> {
    const [row] = await manager.query<Pick<SequenceRow, 'last_number'>[]>(
      `INSERT INTO "sanction_process_sequences" ("tenant_id", "type", "year", "last_number")
       VALUES ($1, $2, $3, 1)
       ON CONFLICT ("tenant_id", "type", "year")
       DO UPDATE SET "last_number" = "sanction_process_sequences"."last_number" + 1
       RETURNING "last_number"`,
      [tenantId, type, year],
    );
    return row.last_number;
  }

  async overview(tenantId: string): Promise<SanctionNumberingView[]> {
    const year = sanctionYear();
    const rows = await this.dataSource.query<SequenceRow[]>(
      `SELECT "type", "last_number" FROM "sanction_process_sequences"
       WHERE "tenant_id" = $1 AND "year" = $2`,
      [tenantId, year],
    );
    const lastByType = new Map(rows.map((row) => [row.type, row.last_number]));
    return Object.values(SanctionProcessType).map((type) =>
      toView(type, year, lastByType.get(type) ?? 0),
    );
  }

  /**
   * Fija el próximo consecutivo del tipo en el año en curso. Nunca retrocede
   * por debajo de lo ya asignado, para no repetir números.
   */
  async configure(
    tenantId: string,
    type: SanctionProcessType,
    nextNumber: number,
    actor: AuditActor,
  ): Promise<SanctionNumberingView> {
    const year = sanctionYear();
    const lastNumber = nextNumber - 1;

    return this.dataSource.transaction(async (manager) => {
      const previous = await lockedLastNumber(manager, tenantId, type, year);
      if (lastNumber < previous) throw tooLowError(previous);

      const [row] = await manager.query<Pick<SequenceRow, 'last_number'>[]>(
        `INSERT INTO "sanction_process_sequences" ("tenant_id", "type", "year", "last_number")
         VALUES ($1, $2, $3, $4)
         ON CONFLICT ("tenant_id", "type", "year")
         DO UPDATE SET "last_number" = EXCLUDED."last_number"
         WHERE "sanction_process_sequences"."last_number" <= EXCLUDED."last_number"
         RETURNING "last_number"`,
        [tenantId, type, year, lastNumber],
      );
      if (!row) {
        throw tooLowError(
          await lockedLastNumber(manager, tenantId, type, year),
        );
      }

      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.SanctionNumberingConfigured,
          entityType: AuditEntityType.SanctionNumbering,
          entityId: `${type}-${year}`,
          previousValues: { type, year, nextNumber: previous + 1 },
          newValues: { type, year, nextNumber },
          meta: actor.meta,
        },
        manager,
      );
      return toView(type, year, lastNumber);
    });
  }
}

async function lockedLastNumber(
  manager: EntityManager,
  tenantId: string,
  type: SanctionProcessType,
  year: number,
): Promise<number> {
  const [row] = await manager.query<Pick<SequenceRow, 'last_number'>[]>(
    `SELECT "last_number" FROM "sanction_process_sequences"
     WHERE "tenant_id" = $1 AND "type" = $2 AND "year" = $3 FOR UPDATE`,
    [tenantId, type, year],
  );
  return row?.last_number ?? 0;
}

const tooLowError = (lastNumber: number) =>
  new ConflictException(
    `Ya se asignó el consecutivo ${lastNumber} este año: el próximo debe ser mayor a ${lastNumber}.`,
  );

const toView = (
  type: SanctionProcessType,
  year: number,
  lastNumber: number,
): SanctionNumberingView => ({
  type,
  year,
  lastNumber,
  nextNumber: lastNumber + 1,
});
