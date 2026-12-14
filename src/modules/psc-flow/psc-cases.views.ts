import type { PscConciliationView } from './conciliation/psc-conciliation.views';
import type { FineConfirmationView } from '../fine-assessment/fine-assessment.views';
import type { PropertyRelation } from '../properties/entities/property-occupant.entity';
import type {
  RespondentCapacity,
  RespondentWarning,
} from '../sanction-cases/case-respondents';
import type { SanctionDocumentKind } from '../sanction-cases/entities/sanction-document.entity';
import type { CaseTrailView } from '../sanction-cases/queries/case-trail';
import type {
  SanctionProcessStatus,
  SanctionProcessType,
} from '../sanction-processes/entities/sanction-process.entity';
import type { CouncilAuthorityBasis } from '../sanction-settings/council-authority';
import type { IncidentTimeKind } from './incident-time';
import type {
  OffenderCapacity,
  PscEvidenceKind,
  ReportSource,
} from './psc-incident';
import type { PscRequirementsView } from './psc-opening-requirements';

export interface PscPersonView {
  membershipId: string;
  name: string;
  email: string | null;
}

export interface PscRespondentsView {
  capacity: RespondentCapacity;
  people: PscPersonView[];
  warning: RespondentWarning | null;
}

/** Lo que el formulario necesita al elegir la unidad. */
export interface PscUnitView {
  propertyId: string;
  unitLocation: string;
  monthlyFee: number | null;
  /** Requisitos de la unidad que faltan (cuota). */
  requirements: PscRequirementsView;
  respondents: PscRespondentsView;
  /** Personas del censo de la unidad (para elegir la parte afectada). */
  occupants: (PscPersonView & { relation: PropertyRelation })[];
  /** Expedientes PSC en firme de la unidad (multa sucesiva). */
  previousCases: { id: string; code: string }[];
  /** Expedientes PSC conciliados de la unidad (acuerdo incumplido). */
  conciliatedCases: { id: string; code: string }[];
}

export interface PscEvidenceView {
  id: string;
  kind: PscEvidenceKind;
  description: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  url: string;
  createdAt: Date;
}

export interface PscCaseDocumentView {
  id: string;
  kind: SanctionDocumentKind;
  title: string;
  issuedOn: string;
  url: string;
}

export interface PscCaseView extends CaseTrailView {
  process: {
    id: string;
    code: string;
    type: SanctionProcessType;
    status: SanctionProcessStatus;
    propertyId: string;
    createdAt: Date;
  };
  unitLocation: string;
  monthlyFee: number | null;
  /** `true` mientras el proceso está en REGISTRO. */
  editable: boolean;
  incident: {
    occurredOn: string;
    time: { kind: IncidentTimeKind; from: string | null; to: string | null };
    /** [HORA HECHO] redactada. */
    timeLabel: string;
    place: string;
    reportSource: ReportSource;
    reportSourceOther: string | null;
    /** [FUENTE REPORTE] redactada. */
    reportSourceLabel: string;
    /** Datos internos de quien reporta: ninguna plantilla los muestra. */
    reporter: {
      name: string | null;
      contact: string | null;
      property: {
        id: string;
        section: string | null;
        unit: string;
        location: string;
      } | null;
    };
    offenderCapacity: OffenderCapacity;
    description: string;
    affectedParty: {
      membershipId: string | null;
      name: string;
      email: string | null;
    } | null;
    previousProcess: { id: string; code: string } | null;
    /** Expediente conciliado cuyo acuerdo se incumplió (no vuelve a la conciliación). */
    breachedAgreementProcess: { id: string; code: string } | null;
    councilAuthority: { basis: CouncilAuthorityBasis; text: string };
    updatedAt: Date;
  };
  /** Responsables calculados hoy; se fijan al citar. */
  respondents: PscRespondentsView;
  evidence: PscEvidenceView[];
  /** Conducta confirmada por el Consejo con la decisión de conciliación; `null` en REGISTRO. */
  classification: FineConfirmationView | null;
  /** Actos expedidos (auto de apertura, invitación y cierre de la conciliación). */
  documents: PscCaseDocumentView[];
  /** Conciliación previa; `null` si el expediente no pasó por ella. */
  conciliation: PscConciliationView | null;
}
