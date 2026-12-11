import type { FineCalculation } from '../fine-assessment/rules/fine-calculator';
import type { CaseAudience } from '../sanction-cases/case-audience';
import type { CaseOwner } from '../sanction-cases/entities/sanction-case-file.entity';

export const NO_RESPONDENTS =
  'La unidad no tiene responsables registrados en el censo (arrendatarios o propietarios).';
export const NO_REACHABLE_RESPONDENTS =
  'Ningún responsable del proceso tiene correo ni forma de notificación registrada en el censo.';

export interface SummonsReadinessInput {
  calculation: FineCalculation;
  respondents: readonly CaseOwner[];
  audience: Pick<CaseAudience, 'principals'>;
}

/**
 * [MOTIVO BLOQUEO] del paso 5.4: lo que impide fijar el valor o enviar la
 * citación y que la administración debe corregir (cuota en la ficha del
 * inmueble, responsables o correos en el censo). Vacío si se puede citar.
 */
export function summonsBlockers({
  calculation,
  respondents,
  audience,
}: SummonsReadinessInput): string[] {
  const blockers =
    calculation.kind === 'BLOCKED' ? [...calculation.missing] : [];
  if (!respondents.length) {
    blockers.push(NO_RESPONDENTS);
  } else if (!audience.principals.length) {
    blockers.push(NO_REACHABLE_RESPONDENTS);
  }
  return blockers;
}
