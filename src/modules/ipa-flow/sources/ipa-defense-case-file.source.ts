import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { StorageService } from '../../../shared/storage';
import {
  type ContextDocumentRef,
  fingerprintOf,
} from '../../ai-context/agent-context/agent-context.types';
import { formatAssemblyCode } from '../../assemblies/assembly-code';
import {
  type DefenseCaseFile,
  DefenseCaseFileSource,
} from '../../defense-analysis/case-file/defense-case-file';
import { DefenseStage } from '../../defense-analysis/defense-stage';
import { SanctionAttachmentOrigin } from '../../sanction-cases/entities/sanction-attachment.entity';
import {
  SanctionSubmission,
  SanctionSubmissionKind,
} from '../../sanction-cases/entities/sanction-submission.entity';
import { SanctionAttachments } from '../../sanction-cases/sanction-attachments.service';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { findIpaCaseFile } from './ipa-case-files';

/** Escrito y pruebas de cada etapa. */
const STAGES = {
  [DefenseStage.Defense]: {
    kind: SanctionSubmissionKind.Defense,
    origin: SanctionAttachmentOrigin.Defense,
  },
  [DefenseStage.Appeal]: {
    kind: SanctionSubmissionKind.Appeal,
    origin: SanctionAttachmentOrigin.Appeal,
  },
} as const;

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
    const { kind, origin } = STAGES[stage];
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
    return {
      processId,
      processCode: file.sanctionProcess!.code,
      stage,
      assembly: {
        id: file.assembly.id,
        code: formatAssemblyCode(file.assembly.heldOn, file.assembly.number),
        heldOn: file.assembly.heldOn,
      },
      ownerName: file.ownerNames,
      unitLocation: file.unitLocation,
      allegation: file.reason,
      notifiedAt: notifiedOn ? new Date(`${notifiedOn}T12:00:00-05:00`) : null,
      submittedAt: submission.submittedAt,
      statement: submission.statement,
      evidence: evidence.map((attachment): ContextDocumentRef => ({
        id: attachment.id,
        name: attachment.fileName,
        fileName: attachment.fileName,
        contentType: attachment.contentType,
        sizeBytes: attachment.sizeBytes,
        fingerprint: fingerprintOf(attachment.storageKey),
        read: () => this.storage.read(tenantId, attachment.storageKey),
      })),
    };
  }
}
