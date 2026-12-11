import { SanctionAttachmentOrigin } from '../../sanction-cases/entities/sanction-attachment.entity';
import { SanctionSubmissionKind } from '../../sanction-cases/entities/sanction-submission.entity';
import { DefenseStage } from '../defense-stage';

/** Escrito y origen de las pruebas que se analizan en cada etapa. */
export const DEFENSE_STAGE_SUBMISSIONS = {
  [DefenseStage.Defense]: {
    kind: SanctionSubmissionKind.Defense,
    origin: SanctionAttachmentOrigin.Defense,
  },
  [DefenseStage.Appeal]: {
    kind: SanctionSubmissionKind.Appeal,
    origin: SanctionAttachmentOrigin.Appeal,
  },
} as const;
