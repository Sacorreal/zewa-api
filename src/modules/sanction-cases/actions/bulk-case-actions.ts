import { Injectable } from '@nestjs/common';
import type { AuditActor } from '../../audit/audit-actor';
import {
  AuthorizationDenyCode,
  authorizationDenied,
} from '../../authorization/authorization-errors';
import {
  Capability,
  type CapabilityKey,
} from '../../authorization/capability-keys';
import type { BulkCaseActionDto } from '../dto/bulk-case-action.dto';
import { BulkCaseAction } from '../dto/bulk-case-action.dto';
import type { CaseActionResult } from './case-action-rules';
import { CouncilCaseActions } from './council-case-actions';
import { OfficeCaseActions } from './office-case-actions';

export interface BulkItemResult {
  processId: string;
  ok: boolean;
  status?: CaseActionResult['status'];
  error?: string;
}

type Runner = (
  tenantId: string,
  processId: string,
  dto: BulkCaseActionDto,
  actor: AuditActor,
) => Promise<CaseActionResult>;

/**
 * Cambio masivo de estados: ejecuta la misma acción, con sus mismas reglas,
 * sobre cada expediente por separado. Un expediente que no admite la acción
 * no detiene los demás; cada uno informa su resultado.
 */
@Injectable()
export class BulkCaseActions {
  private readonly actions: Record<
    BulkCaseAction,
    { capability: CapabilityKey; run: Runner }
  >;

  constructor(council: CouncilCaseActions, office: OfficeCaseActions) {
    this.actions = {
      [BulkCaseAction.NoDefenseResolution]: {
        capability: Capability.SanctionsCouncilDecide,
        run: (tenantId, processId, dto, actor) =>
          council.resolveWithoutDefense(
            tenantId,
            processId,
            {
              minutesNumber: dto.minutesNumber!,
              sessionDate: dto.sessionDate!,
              notes: dto.notes,
            },
            actor,
          ),
      },
      [BulkCaseAction.JudicialNotFiled]: {
        capability: Capability.SanctionsCouncilDecide,
        run: (tenantId, processId, _dto, actor) =>
          council.answerJudicialInquiry(
            tenantId,
            processId,
            { filed: false },
            actor,
          ),
      },
      [BulkCaseAction.AccountingCharged]: {
        capability: Capability.SanctionAccountingCharge,
        run: (tenantId, processId, _dto, actor) =>
          office.markCharged(tenantId, processId, actor),
      },
      [BulkCaseAction.PaymentPending]: {
        capability: Capability.SanctionPaymentsManage,
        run: (tenantId, processId, _dto, actor) =>
          office.markPaymentPending(tenantId, processId, actor),
      },
    };
  }

  async run(
    tenantId: string,
    capabilities: readonly string[],
    dto: BulkCaseActionDto,
    actor: AuditActor,
  ): Promise<BulkItemResult[]> {
    const action = this.actions[dto.action];
    if (!capabilities.includes(action.capability)) {
      throw authorizationDenied(
        AuthorizationDenyCode.CapabilityDenied,
        'Tu rol no puede ejecutar esta acción.',
      );
    }
    const results: BulkItemResult[] = [];
    for (const processId of new Set(dto.processIds)) {
      try {
        const { status } = await action.run(tenantId, processId, dto, actor);
        results.push({ processId, ok: true, status });
      } catch (error) {
        results.push({
          processId,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return results;
  }
}
