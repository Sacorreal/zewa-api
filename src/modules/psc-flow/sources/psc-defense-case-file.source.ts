import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { StorageService } from '../../../shared/storage';
import {
  type DefenseCaseFile,
  DefenseCaseFileSource,
} from '../../defense-analysis/case-file/defense-case-file';
import { DEFENSE_STAGE_SUBMISSIONS } from '../../defense-analysis/case-file/defense-stage-submissions';
import { DefenseStage } from '../../defense-analysis/defense-stage';
import { FineAssessment } from '../../fine-assessment/entities/fine-assessment.entity';
import { attachmentDocumentRef } from '../../sanction-cases/attachment-document-ref';
import { SanctionCaseFile } from '../../sanction-cases/entities/sanction-case-file.entity';
import { SanctionSubmission } from '../../sanction-cases/entities/sanction-submission.entity';
import { describeRespondentCapacity } from '../../sanction-cases/respondent-capacity';
import { SanctionAttachments } from '../../sanction-cases/sanction-attachments.service';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  formatLongDate,
  joinNames,
} from '../../sanction-documents/template-formatters';
import { describeIncidentTime } from '../incident-time';
import { OFFENDER_CAPACITY_WORDING } from '../psc-incident';
import { findPscIncident } from '../psc-incidents';
import { uploadedEvidenceOf } from '../psc-evidence';
import { describeInfringedRule } from '../psc-template-values';

/**
 * Descargos o reposición de un expediente PSC, para el analista: el hecho con
 * modo, tiempo y lugar, la conducta de la tasación fijada, las pruebas del
 * registro (P1…, como en la consulta pública) y las del escrito. Nunca los
 * datos de quien reportó. Sin capa de proceso: el marco es ZEWA + conjunto.
 */
@Injectable()
export class PscDefenseCaseFileSource extends DefenseCaseFileSource {
  readonly processType = SanctionProcessType.Coexistence;

  constructor(
    private readonly dataSource: DataSource,
    private readonly attachments: SanctionAttachments,
    private readonly storage: StorageService,
  ) {
    super();
  }

  async load(
    tenantId: string,
    processId: string,
    stage: DefenseStage,
  ): Promise<DefenseCaseFile | null> {
    const manager = this.dataSource.manager;
    const { kind, origin } = DEFENSE_STAGE_SUBMISSIONS[stage];
    const [incident, file, assessment, submission] = await Promise.all([
      findPscIncident(manager, tenantId, processId),
      manager
        .getRepository(SanctionCaseFile)
        .findOneBy({ tenantId, sanctionProcessId: processId }),
      manager
        .getRepository(FineAssessment)
        .findOneBy({ tenantId, sanctionProcessId: processId }),
      manager
        .getRepository(SanctionSubmission)
        .findOneBy({ tenantId, sanctionProcessId: processId, kind }),
    ]);
    if (!incident || !file || !submission) return null;
    const [caseEvidence, evidence] = await Promise.all([
      uploadedEvidenceOf(manager, tenantId, processId),
      this.attachments.uploadedOf(manager, { tenantId, processId, origin }),
    ]);
    const notifiedOn =
      stage === DefenseStage.Defense
        ? file.summonsNotifiedOn
        : file.resolutionNotifiedOn;
    const respondents = {
      capacity: file.respondentCapacity,
      names: file.respondents.map(({ name }) => name),
    };
    const rule = assessment?.rule ?? null;
    return {
      processId,
      processType: this.processType,
      processCode: incident.sanctionProcess!.code,
      stage,
      processContext: null,
      respondent: {
        name: joinNames(respondents.names),
        capacity: describeRespondentCapacity(respondents),
      },
      unitLocation: file.unitLocation,
      matter: [
        `Hecho: ${formatLongDate(incident.occurredOn)}, ${describeIncidentTime({
          kind: incident.timeKind,
          from: incident.timeFrom,
          to: incident.timeTo,
        })}, en ${incident.place}`,
        `Calidad del infractor: ${OFFENDER_CAPACITY_WORDING[incident.offenderCapacity]}`,
        ...(rule
          ? [
              `Conducta: ${rule.conduct?.name ?? rule.key}`,
              `Norma: ${describeInfringedRule(rule) ?? 'sin cita registrada'}`,
            ]
          : []),
      ],
      allegation: incident.description,
      notifiedAt: notifiedOn ? new Date(`${notifiedOn}T12:00:00-05:00`) : null,
      submittedAt: submission.submittedAt,
      statement: submission.statement,
      caseEvidence: caseEvidence.map(({ attachment, description }) =>
        attachmentDocumentRef(this.storage, attachment!, description),
      ),
      evidence: evidence.map((attachment) =>
        attachmentDocumentRef(this.storage, attachment),
      ),
    };
  }
}
