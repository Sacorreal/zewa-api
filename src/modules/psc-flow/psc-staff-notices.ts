import { Injectable } from '@nestjs/common';
import { UnitLocationSchemes } from '../properties/unit-location/unit-location-schemes';
import { CaseRecipients } from '../sanction-cases/case-recipients';
import type { CaseWork } from '../sanction-cases/case-unit-of-work';
import type { SanctionDocument } from '../sanction-cases/entities/sanction-document.entity';
import { SanctionCaseLinks } from '../sanction-cases/links/sanction-case-links';
import { SanctionCaseNotices } from '../sanction-cases/sanction-case-notices';
import type { SanctionMessageKind } from '../sanction-cases/sanction-message-kind';
import { staffNoticeEmail } from '../sanction-documents/case-emails';
import { SANCTION_STATUS_LABELS } from '../sanction-processes/sanction-status-labels';
import { formatUnitLocation } from '../tenants/unit-location-scheme';
import type { PscIncident } from './entities/psc-incident.entity';

/** A quién va un aviso interno: el correo del Consejo, la administración o ambos. */
export enum StaffAudience {
  Council = 'COUNCIL',
  Administration = 'ADMINISTRATION',
  CouncilAndAdministration = 'COUNCIL_AND_ADMINISTRATION',
}

export interface StaffNotice {
  audience: StaffAudience;
  message: SanctionMessageKind;
  /** [ASUNTO AVISO]. */
  subject: string;
  /** [TEXTO AVISO]. */
  paragraphs: string[];
  /** PDF adjunto, si la fila de la tabla de avisos lo indica. */
  document?: SanctionDocument | null;
}

/**
 * Avisos internos del flujo PSC ([EMAIL-AVISOS INTERNOS PSC]): a nombre del
 * conjunto, uno por destinatario, con el estado actual y el enlace a la ficha.
 * Si el conjunto no tiene correo del Consejo, ese aviso no sale.
 */
@Injectable()
export class PscStaffNotices {
  constructor(
    private readonly notices: SanctionCaseNotices,
    private readonly recipients: CaseRecipients,
    private readonly links: SanctionCaseLinks,
    private readonly schemes: UnitLocationSchemes,
  ) {}

  async send(
    work: CaseWork,
    incident: PscIncident,
    notice: StaffNotice,
  ): Promise<void> {
    const process = incident.sanctionProcess!;
    const scheme = await this.schemes.of(work.tenantId, work.manager);
    const context = {
      processCode: process.code,
      unitLocation: formatUnitLocation(scheme, process.property!),
    };
    const caseUrl = this.links.workspaceUrlFor(process.id);
    await this.notices.send(work, {
      process,
      message: notice.message,
      document: notice.document ?? null,
      recipients: await this.recipientsOf(work, notice.audience),
      content: (recipient) =>
        staffNoticeEmail(context, {
          recipientName: recipient.name,
          subject: notice.subject,
          paragraphs: notice.paragraphs,
          statusLabel: SANCTION_STATUS_LABELS[process.status],
          caseUrl,
        }),
    });
  }

  private recipientsOf(work: CaseWork, audience: StaffAudience) {
    const { manager, tenantId } = work;
    switch (audience) {
      case StaffAudience.Council:
        return this.recipients.councilOf(manager, tenantId);
      case StaffAudience.Administration:
        return this.recipients.administratorsOf(manager, tenantId);
      case StaffAudience.CouncilAndAdministration:
        return this.recipients.staffOf(manager, tenantId);
    }
  }
}
