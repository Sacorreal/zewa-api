import type {
  CaseOwner,
  SanctionCaseFile,
} from './entities/sanction-case-file.entity';
import { SanctionRecipientRole } from './entities/sanction-notification.entity';
import { RespondentCapacity } from './respondent-capacity';
import type { CaseRecipient } from './sanction-case-notices';

/** Partes del proceso fijadas en el expediente. */
export interface CaseParties {
  capacity: RespondentCapacity;
  respondents: readonly CaseOwner[];
  owners: readonly CaseOwner[];
}

/**
 * A quién se notifican los actos: los destinatarios principales (su entrega
 * notifica el acto y reciben los enlaces a los formularios) y quienes reciben
 * la copia informativa, sin enlaces ni efectos sobre los plazos.
 */
export interface CaseAudience {
  principals: CaseRecipient[];
  informed: CaseRecipient[];
}

export const partiesOf = (
  caseFile: Pick<
    SanctionCaseFile,
    'respondentCapacity' | 'respondents' | 'owners'
  >,
): CaseParties => ({
  capacity: caseFile.respondentCapacity,
  respondents: caseFile.respondents,
  owners: caseFile.owners,
});

const withRole = (
  people: readonly CaseOwner[],
  role: SanctionRecipientRole,
): CaseRecipient[] =>
  people
    .filter((person): person is CaseOwner & { email: string } =>
      Boolean(person.email),
    )
    .map(({ name, email }) => ({ role, name, email }));

const asRole = (
  recipients: readonly CaseRecipient[],
  role: SanctionRecipientRole,
): CaseRecipient[] => recipients.map((recipient) => ({ ...recipient, role }));

/**
 * Regla única de destinatarios del expediente: si los responsables son los
 * propietarios, ellos y sus apoderados con poder vigente; si son los
 * arrendatarios, ellos, y los propietarios con sus apoderados reciben la
 * copia informativa. Las personas sin correo quedan fuera (se notifican en
 * físico).
 */
export function caseAudience(
  parties: CaseParties,
  proxies: readonly CaseRecipient[],
): CaseAudience {
  if (parties.capacity === RespondentCapacity.Lessee) {
    return {
      principals: withRole(parties.respondents, SanctionRecipientRole.Lessee),
      informed: [
        ...withRole(parties.owners, SanctionRecipientRole.OwnerCopy),
        ...asRole(proxies, SanctionRecipientRole.ProxyCopy),
      ],
    };
  }
  return {
    principals: [
      ...withRole(parties.respondents, SanctionRecipientRole.Owner),
      ...asRole(proxies, SanctionRecipientRole.Proxy),
    ],
    informed: [],
  };
}
