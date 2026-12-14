import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { EmailContent } from '../../../shared/notifications/email/templates/email-layout';
import { FineAssessmentService } from '../../fine-assessment/assessment/fine-assessment.service';
import { UnitLocationSchemes } from '../../properties/unit-location/unit-location-schemes';
import type { CaseAudience } from '../../sanction-cases/case-audience';
import { CaseRecipients } from '../../sanction-cases/case-recipients';
import {
  type CaseRespondentSet,
  CaseRespondents,
} from '../../sanction-cases/case-respondents';
import type { CaseWork } from '../../sanction-cases/case-unit-of-work';
import type { SanctionDocument } from '../../sanction-cases/entities/sanction-document.entity';
import { SanctionRecipientRole } from '../../sanction-cases/entities/sanction-notification.entity';
import { SanctionCaseLinks } from '../../sanction-cases/links/sanction-case-links';
import { describeRespondentCapacity } from '../../sanction-cases/respondent-capacity';
import {
  type CaseRecipient,
  SanctionCaseNotices,
} from '../../sanction-cases/sanction-case-notices';
import { SanctionMessageKind } from '../../sanction-cases/sanction-message-kind';
import type { CaseEmailContext } from '../../sanction-documents/case-emails';
import { formatClockTime } from '../incident-time';
import {
  PscNoticeUse,
  pscConciliationCopyEmail,
  pscNotificationEmail,
} from '../../sanction-documents/psc-case-emails';
import {
  formatCitations,
  formatLongDate,
  joinNames,
} from '../../sanction-documents/template-formatters';
import type { TemplateValues } from '../../sanction-documents/template-variables';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { formatUnitLocation } from '../../tenants/unit-location-scheme';
import type { PscIncident } from '../entities/psc-incident.entity';
import { pscActValues } from '../psc-act-facts';
import {
  CONCILIATION_OUTCOME_LABELS,
  conciliationPartiesOf,
  numberedCommitments,
} from './conciliation-rules';
import type { PscConciliation } from './entities/psc-conciliation.entity';

/** Sin citas (regla definida por el administrador), el fundamento es la tabla confirmada. */
const BASIS_WITHOUT_CITATIONS =
  'la tabla de tasación confirmada por el conjunto';

/** Lo que comparten los actos y correos de la conciliación de un expediente. */
export interface ConciliationCase {
  incident: PscIncident;
  conciliation: PscConciliation;
  respondents: CaseRespondentSet;
  audience: CaseAudience;
  values: TemplateValues;
  context: CaseEmailContext;
}

/** Enlace de renuncia por correo de destinatario (en minúsculas). */
export type WaiverUrls = ReadonlyMap<string, string>;

/**
 * Variables, destinatarios y correos de la conciliación previa (paso 5.3.1).
 * La etapa ocurre antes de la citación, así que no hay `SanctionCaseFile`:
 * los responsables se calculan en vivo desde el censo. Ningún correo de la
 * etapa lleva el enlace de consulta pública (que existe desde la citación).
 */
@Injectable()
export class PscConciliationNotices {
  constructor(
    private readonly respondents: CaseRespondents,
    private readonly recipients: CaseRecipients,
    private readonly schemes: UnitLocationSchemes,
    private readonly assessments: FineAssessmentService,
    private readonly notices: SanctionCaseNotices,
    private readonly links: SanctionCaseLinks,
  ) {}

  /** [ENLACE RENUNCIA CONCILIACION] con el token del destinatario. */
  waiverUrlFor(token: string): string {
    return this.links.conciliationWaiverUrlFor(token);
  }

  /** Lee en serie: `manager` puede ser el de una transacción. */
  async caseOf(
    manager: EntityManager,
    incident: PscIncident,
    conciliation: PscConciliation,
  ): Promise<ConciliationCase> {
    const { tenantId } = incident;
    const process = incident.sanctionProcess!;
    const tenant = await manager
      .getRepository(Tenant)
      .findOneByOrFail({ id: tenantId });
    const scheme = await this.schemes.of(tenantId, manager);
    const unitLocation = formatUnitLocation(scheme, process.property!);
    const respondents = await this.respondents.of(
      manager,
      tenantId,
      process.propertyId,
    );
    const owners = await this.recipients.ownersOf(
      manager,
      tenantId,
      process.propertyId,
    );
    const audience = await this.recipients.audienceOf(
      manager,
      tenantId,
      process.propertyId,
      {
        capacity: respondents.capacity,
        respondents: respondents.people,
        owners,
      },
    );
    const { rule } = await this.assessments.preview(
      tenantId,
      process.id,
      manager,
    );
    const names = respondents.people.map(({ name }) => name);
    const respondentNames = joinNames(names);
    const respondentCapacity = describeRespondentCapacity({
      capacity: respondents.capacity,
      names,
    });
    const values: TemplateValues = {
      ...(await pscActValues(
        manager,
        incident,
        rule && { rule, modifierKeys: [], precedents: [] },
      )),
      unitLocation,
      respondentNames,
      respondentCapacity,
      conciliationParties: conciliationPartiesOf({
        respondents: respondentNames,
        respondentCapacity,
        unitLocation,
        tenantName: tenant.name,
        affectedPartyName: incident.affectedPartyName,
      }),
      ...conciliationValues(conciliation),
    };
    return {
      incident,
      conciliation,
      respondents,
      audience,
      values,
      context: {
        tenantName: tenant.name,
        processCode: process.code,
        unitLocation,
        reason: incident.description,
        caseStatusUrl: this.links.urlsFor(process.id).caseStatusUrl,
      },
    };
  }

  /**
   * Invitación a la audiencia: a los responsables (y sus apoderados si son
   * los propietarios) con su enlace de renuncia, y a la parte afectada sin él
   * (CA-16). La invitación no genera copia informativa.
   */
  async sendInvitation(
    work: CaseWork,
    found: ConciliationCase,
    document: SanctionDocument,
    waiverUrls: WaiverUrls,
  ): Promise<void> {
    const affectedParty = this.affectedPartyOf(found.incident);
    await this.notices.send(work, {
      process: found.incident.sanctionProcess!,
      message: SanctionMessageKind.ConciliationInvitation,
      document,
      recipients: [...found.audience.principals, ...affectedParty],
      content: (recipient) => {
        const waiverUrl = waiverUrls.get(recipient.email.toLowerCase());
        return this.notification(found, recipient, {
          use: waiverUrl
            ? PscNoticeUse.ConciliationInvitation
            : PscNoticeUse.ConciliationInvitationAffectedParty,
          issuedOn: document.issuedOn,
          values: { ...found.values, conciliationWaiverUrl: waiverUrl },
        });
      },
    });
  }

  /** Cancelación de la audiencia por renuncia: solo a la parte afectada (CA-22). */
  async sendCancellation(
    work: CaseWork,
    found: ConciliationCase,
  ): Promise<void> {
    await this.notices.send(work, {
      process: found.incident.sanctionProcess!,
      message: SanctionMessageKind.ConciliationCancelled,
      recipients: this.affectedPartyOf(found.incident),
      content: (recipient) =>
        this.notification(found, recipient, {
          use: PscNoticeUse.ConciliationCancelled,
          values: found.values,
        }),
    });
  }

  /** Auto de cierre por acuerdo a los responsables, con copia informativa a los propietarios. */
  async sendClosure(
    work: CaseWork,
    found: ConciliationCase,
    document: SanctionDocument,
  ): Promise<void> {
    const process = found.incident.sanctionProcess!;
    await this.notices.send(work, {
      process,
      message: SanctionMessageKind.ConciliationOutcome,
      document,
      recipients: found.audience.principals,
      content: (recipient) =>
        this.notification(found, recipient, {
          use: PscNoticeUse.ConciliationClosure,
          issuedOn: document.issuedOn,
          values: found.values,
        }),
    });
    await this.notices.send(work, {
      process,
      message: SanctionMessageKind.ConciliationOutcome,
      document,
      recipients: found.audience.informed,
      content: (recipient) =>
        pscConciliationCopyEmail(found.context, {
          recipientName: recipient.name,
          document,
          values: found.values,
        }),
    });
  }

  private notification(
    found: ConciliationCase,
    recipient: CaseRecipient,
    input: { use: PscNoticeUse; values: TemplateValues; issuedOn?: string },
  ): EmailContent {
    return pscNotificationEmail(found.context, {
      recipientName: recipient.name,
      use: input.use,
      values: input.values,
      issuedOn: input.issuedOn && formatLongDate(input.issuedOn),
    });
  }

  private affectedPartyOf(incident: PscIncident): CaseRecipient[] {
    return incident.affectedPartyName && incident.affectedPartyEmail
      ? [
          {
            role: SanctionRecipientRole.AffectedParty,
            name: incident.affectedPartyName,
            email: incident.affectedPartyEmail,
          },
        ]
      : [];
  }
}

/** Variables propias de la etapa ([FUNDAMENTO CONCILIACION], audiencia, plazo, resultado). */
export function conciliationValues(
  conciliation: PscConciliation,
): TemplateValues {
  return {
    conciliationBasis: conciliation.basis.length
      ? formatCitations(conciliation.basis)
      : BASIS_WITHOUT_CITATIONS,
    conciliationTermDays: String(conciliation.termDays),
    conciliationDeadline: formatLongDate(conciliation.deadline),
    conciliationHearingDate:
      conciliation.hearingDate && formatLongDate(conciliation.hearingDate),
    conciliationHearingTime:
      conciliation.hearingTime && formatClockTime(conciliation.hearingTime),
    conciliationHearingPlace: conciliation.hearingPlace,
    conciliationOutcome:
      conciliation.outcome && CONCILIATION_OUTCOME_LABELS[conciliation.outcome],
    conciliationWaiverReason: conciliation.waiverReason,
    conciliationCommitments: conciliation.commitments.length
      ? numberedCommitments(conciliation.commitments)
      : null,
  };
}
