import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  configureSequence,
  lastInSequence,
  nextInSequence,
  type YearlySequence,
} from '../../shared/sequences/yearly-sequence';
import { colombiaYearOf } from '../../utils/colombia-date';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { formatCouncilMinutesCode } from './council-minutes-code';
import type { CouncilMinutesNumberingView } from './council-sessions.views';

const COUNCIL_MINUTES_SEQUENCE: YearlySequence = {
  table: 'council_minutes_sequences',
  scopeColumns: ['tenant_id'],
};

/**
 * Único dueño del consecutivo de las actas del Consejo, por conjunto y año.
 * El año es el de la fecha de la sesión en Colombia, así el consecutivo
 * reinicia cada 1.º de enero.
 */
@Injectable()
export class CouncilMinutesNumbering {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** Asigna el siguiente consecutivo del año dentro de la transacción del llamador. */
  next(manager: EntityManager, tenantId: string, year: number) {
    return nextInSequence(manager, COUNCIL_MINUTES_SEQUENCE, [tenantId], year);
  }

  async overview(tenantId: string): Promise<CouncilMinutesNumberingView> {
    const year = colombiaYearOf();
    const lastNumber = await lastInSequence(
      this.dataSource,
      COUNCIL_MINUTES_SEQUENCE,
      [tenantId],
      year,
    );
    return toView(year, lastNumber);
  }

  /** Fija el próximo consecutivo del año en curso; nunca por debajo de lo ya asignado. */
  configure(
    tenantId: string,
    nextNumber: number,
    actor: AuditActor,
  ): Promise<CouncilMinutesNumberingView> {
    const year = colombiaYearOf();
    return this.dataSource.transaction(async (manager) => {
      const { previousLast, lastNumber } = await configureSequence(
        manager,
        COUNCIL_MINUTES_SEQUENCE,
        [tenantId],
        year,
        nextNumber,
      );
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.CouncilMinutesNumberingConfigured,
          entityType: AuditEntityType.CouncilMinutesNumbering,
          entityId: String(year),
          previousValues: { year, nextNumber: previousLast + 1 },
          newValues: { year, nextNumber },
          meta: actor.meta,
        },
        manager,
      );
      return toView(year, lastNumber);
    });
  }
}

const toView = (
  year: number,
  lastNumber: number,
): CouncilMinutesNumberingView => ({
  year,
  lastNumber,
  nextNumber: lastNumber + 1,
  nextCode: formatCouncilMinutesCode({ year, number: lastNumber + 1 }),
});
