import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { SanctionProcessStatus } from '../../sanction-processes/entities/sanction-process.entity';
import { isStageDue } from '../case-deadlines';
import {
  SanctionSubmission,
  type SanctionSubmissionKind,
} from '../entities/sanction-submission.entity';
import type { CaseContext } from '../flow/case-context';
import { enforcementOf } from '../sanction-enforcement';

/** Resultado de una acción: el estado en que quedó el expediente. */
export interface CaseActionResult {
  processId: string;
  status: SanctionProcessStatus;
}

export const resultOf = ({ process }: CaseContext): CaseActionResult => ({
  processId: process.id,
  status: process.status,
});

/**
 * Si el plazo de la etapa ya venció, la acción no procede: el temporizador
 * aplica lo que corresponde (p. ej. el cierre por vencimiento de términos).
 */
export function assertStageOpen(context: CaseContext, today: string): void {
  if (
    isStageDue(
      context.process.status,
      context.caseFile,
      enforcementOf(context.assessment),
      today,
    )
  ) {
    throw new ConflictException(
      'El plazo de esta etapa ya venció; el expediente se actualizará automáticamente.',
    );
  }
}

/** Escrito presentado en la etapa (descargos o reposición), o `null`. */
export function submissionOf(
  manager: EntityManager,
  { process }: CaseContext,
  kind: SanctionSubmissionKind,
): Promise<SanctionSubmission | null> {
  return manager.getRepository(SanctionSubmission).findOneBy({
    tenantId: process.tenantId,
    sanctionProcessId: process.id,
    kind,
  });
}

/** [TRAMITE DE RECURSOS] según el camino del expediente (paso 3.5). */
export const APPEAL_OUTCOMES = {
  noAppeal:
    'No se interpuso recurso de reposición ni impugnación judicial dentro de los términos establecidos.',
  appealDismissed:
    'El recurso de reposición fue resuelto negativamente y no se interpuso impugnación judicial dentro del término legal.',
  rulingConfirms:
    'La impugnación judicial fue resuelta mediante fallo que confirma la sanción.',
} as const;
