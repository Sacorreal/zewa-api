import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { StorageService } from '../../../shared/storage';
import { formatAssemblyCode } from '../../assemblies/assembly-code';
import { ASSEMBLY_CONTEXT_KIND } from '../../assemblies/assembly-context.source';
import {
  type DefenseCaseFile,
  DefenseCaseFileSource,
} from '../../defense-analysis/case-file/defense-case-file';
import { DEFENSE_STAGE_SUBMISSIONS } from '../../defense-analysis/case-file/defense-stage-submissions';
import { DefenseStage } from '../../defense-analysis/defense-stage';
import { attachmentDocumentRef } from '../../sanction-cases/attachment-document-ref';
import { SanctionSubmission } from '../../sanction-cases/entities/sanction-submission.entity';
import { SanctionAttachments } from '../../sanction-cases/sanction-attachments.service';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { findIpaCaseFile } from './ipa-case-files';

/** Descargos o reposición de un expediente IPA, para el analista. */
@Injectable()
export class IpaDefenseCaseFileSource extends DefenseCaseFileSource {
  readonly processType = SanctionProcessType.AssemblyParticipation;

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
    const file = await findIpaCaseFile(manager, tenantId, processId);
    if (!file?.assembly) return null;
    const { kind, origin } = DEFENSE_STAGE_SUBMISSIONS[stage];
    const submission = await manager
      .getRepository(SanctionSubmission)
      .findOneBy({ tenantId, sanctionProcessId: processId, kind });
    if (!submission) return null;
    const evidence = await this.attachments.uploadedOf(manager, {
      tenantId,
      processId,
      origin,
    });
    const notifiedOn =
      stage === DefenseStage.Defense
        ? file.summonsNotifiedOn
        : file.resolutionNotifiedOn;
    const assemblyCode = formatAssemblyCode(
      file.assembly.heldOn,
      file.assembly.number,
    );
    return {
      processId,
      processType: this.processType,
      processCode: file.sanctionProcess!.code,
      stage,
      // Capa de proceso: la asamblea del expediente, nunca otra.
      processContext: {
        kind: ASSEMBLY_CONTEXT_KIND,
        referenceId: file.assembly.id,
      },
      respondent: { name: file.ownerNames, capacity: 'propietario' },
      unitLocation: file.unitLocation,
      matter: [
        `Asamblea: ${assemblyCode}, celebrada el ${file.assembly.heldOn}`,
      ],
      allegation: file.reason,
      notifiedAt: notifiedOn ? new Date(`${notifiedOn}T12:00:00-05:00`) : null,
      submittedAt: submission.submittedAt,
      statement: submission.statement,
      caseEvidence: [],
      evidence: evidence.map((attachment) =>
        attachmentDocumentRef(this.storage, attachment),
      ),
    };
  }
}
