import type { AppEventPayload } from '../../../events';

type CouncilRole = AppEventPayload<'council-member.appointed'>['role'];

const COUNCIL_ROLE_LABELS: Record<CouncilRole, string> = {
  PRESIDENTE: 'presidente',
  SECRETARIO: 'secretario',
  MIEMBRO: 'miembro',
};

/** «presidente del consejo de administración», en minúscula para usar dentro de una frase. */
export const describeCouncilRole = (role: CouncilRole): string =>
  `${COUNCIL_ROLE_LABELS[role]} del consejo de administración`;
