import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, In, Not, type EntityManager } from 'typeorm';
import { StorageService } from '../../../shared/storage';
import { todayInColombia } from '../../../utils/colombia-date';
import { joinNames } from '../../sanction-documents/template-formatters';
import { TenantLogoStorage } from '../../tenants/tenant-logo';
import { sanctionOutcomeOf } from '../flow/case-template-values';
import { submissionOf } from '../actions/case-action-rules';
import {
  CaseSubmissions,
  SUBMISSION_STAGES,
  submissionScopeOf,
} from '../case-submissions';
import { CaseUnitOfWork } from '../case-unit-of-work';
import type {
  ReserveAttachmentDto,
  SubmitStatementDto,
} from '../dto/sanction-case.dto';
import {
  SanctionAttachment,
  SanctionAttachmentOrigin,
  SanctionUploadStatus,
} from '../entities/sanction-attachment.entity';
import {
  SanctionDocument,
  SanctionDocumentKind,
} from '../entities/sanction-document.entity';
import { SanctionProcessStatusChange } from '../entities/sanction-process-status-change.entity';
import { SanctionSubmissionKind } from '../entities/sanction-submission.entity';
import { type CaseContext, loadCase } from '../flow/case-context';
import { SanctionCaseLinks } from '../links/sanction-case-links';
import {
  type AttachmentTarget,
  SanctionAttachments,
} from '../sanction-attachments.service';
import type { PublicCaseView, PublicFormView } from './case-public.views';

/** Actos internos que no se muestran en la consulta pública. */
const INTERNAL_DOCUMENTS = [
  SanctionDocumentKind.AccountingOrder,
  SanctionDocumentKind.PscOpeningOrder,
];

const NOT_FOUND = 'El enlace del expediente no es válido.';

/**
 * Consulta y formularios públicos del expediente (sin login). El token del
 * enlace es la única credencial: identifica el expediente y su conjunto.
 */
@Injectable()
export class CasePublicService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly links: SanctionCaseLinks,
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly attachments: SanctionAttachments,
    private readonly submissions: CaseSubmissions,
    private readonly storage: StorageService,
    private readonly logos: TenantLogoStorage,
  ) {}

  async view(token: string): Promise<PublicCaseView> {
    const context = await this.contextOf(token);
    const { process, caseFile, tenant, assessment } = context;
    const manager = this.dataSource.manager;
    const [history, documents, evidence, defenseForm, appealForm] =
      await Promise.all([
        manager.getRepository(SanctionProcessStatusChange).find({
          where: { tenantId: tenant.id, sanctionProcessId: process.id },
          order: { createdAt: 'ASC' },
        }),
        manager.getRepository(SanctionDocument).find({
          where: {
            tenantId: tenant.id,
            sanctionProcessId: process.id,
            kind: Not(In(INTERNAL_DOCUMENTS)),
          },
          order: { createdAt: 'ASC' },
        }),
        // Pruebas de la administración, en el orden de [RELACION PRUEBAS] (P1, P2...).
        manager.getRepository(SanctionAttachment).find({
          where: {
            tenantId: tenant.id,
            sanctionProcessId: process.id,
            origin: SanctionAttachmentOrigin.AdminEvidence,
            uploadStatus: SanctionUploadStatus.Uploaded,
          },
          order: { createdAt: 'ASC' },
        }),
        this.formOf(manager, context, SanctionSubmissionKind.Defense),
        this.formOf(manager, context, SanctionSubmissionKind.Appeal),
      ]);
    return {
      tenant: {
        name: tenant.name,
        logoUrl: await this.logos.urlFor(tenant.id, tenant.logoKey),
      },
      processCode: process.code,
      type: process.type,
      unitLocation: caseFile.unitLocation,
      ownerNames: caseFile.ownerNames,
      respondentNames: joinNames(caseFile.respondents.map(({ name }) => name)),
      respondentCapacity: caseFile.respondentCapacity,
      reason: caseFile.reason,
      status: process.status,
      sanction: sanctionOutcomeOf(assessment),
      dates: {
        summonsNotifiedOn: caseFile.summonsNotifiedOn,
        defenseDeadline: caseFile.defenseDeadline,
        resolutionNumber: caseFile.resolutionNumber,
        resolutionNotifiedOn: caseFile.resolutionNotifiedOn,
        appealDeadline: caseFile.appealDeadline,
        judicialDeadline: caseFile.judicialDeadline,
        accountingChargeOn: caseFile.accountingChargeOn,
      },
      // El historial guarda transiciones: el primer paso es el estado de apertura.
      history: [
        {
          status: history[0]?.fromStatus ?? process.status,
          at: process.createdAt,
        },
        ...history.map(({ toStatus, createdAt }) => ({
          status: toStatus,
          at: createdAt,
        })),
      ],
      documents: await Promise.all(
        documents.map(async (document) => ({
          id: document.id,
          kind: document.kind,
          title: document.title,
          issuedOn: document.issuedOn,
          url: await this.storage.getAccessUrl(
            tenant.id,
            document.storageKey,
            'private',
          ),
        })),
      ),
      evidence: await Promise.all(
        evidence.map(async (attachment, index) => ({
          label: `P${index + 1}`,
          fileName: attachment.fileName,
          url: await this.storage.getAccessUrl(
            tenant.id,
            attachment.storageKey,
            'private',
          ),
        })),
      ),
      defenseForm,
      appealForm,
    };
  }

  async reserveAttachment(
    token: string,
    kind: SanctionSubmissionKind,
    dto: ReserveAttachmentDto,
  ): Promise<AttachmentTarget> {
    const context = await this.contextOf(token);
    await this.assertFormOpen(this.dataSource.manager, context, kind);
    return this.attachments.reserve(this.scopeOf(context, kind), dto, null);
  }

  async confirmAttachment(
    token: string,
    kind: SanctionSubmissionKind,
    attachmentId: string,
  ): Promise<void> {
    const context = await this.contextOf(token);
    await this.attachments.confirm(this.scopeOf(context, kind), attachmentId);
  }

  async cancelAttachment(
    token: string,
    kind: SanctionSubmissionKind,
    attachmentId: string,
  ): Promise<void> {
    const context = await this.contextOf(token);
    await this.attachments.cancel(this.scopeOf(context, kind), attachmentId);
  }

  /** Presenta los descargos o el recurso: uno por etapa, dentro del plazo. */
  async submit(
    token: string,
    kind: SanctionSubmissionKind,
    { statement }: SubmitStatementDto,
  ): Promise<{ submittedAt: Date }> {
    const processId = this.processIdOf(token);
    const { tenantId } = await this.contextOf(token);
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        await this.assertFormOpen(work.manager, context, kind);
        const submission = await this.submissions.record(work, context, {
          kind,
          statement,
          filedOn: todayInColombia(),
          physical: null,
        });
        return { submittedAt: submission.submittedAt };
      },
    );
  }

  private async formOf(
    manager: EntityManager,
    context: CaseContext,
    kind: SanctionSubmissionKind,
  ): Promise<PublicFormView> {
    const form = SUBMISSION_STAGES[kind];
    const submission = await submissionOf(manager, context, kind);
    const until = form.deadlineOf(context);
    return {
      kind,
      open:
        !submission &&
        context.process.status === form.status &&
        Boolean(until) &&
        todayInColombia() <= until!,
      until,
      submittedAt: submission?.submittedAt ?? null,
    };
  }

  private async assertFormOpen(
    manager: EntityManager,
    context: CaseContext,
    kind: SanctionSubmissionKind,
  ): Promise<void> {
    const form = await this.formOf(manager, context, kind);
    if (!form.open) {
      throw new ConflictException(
        form.submittedAt
          ? `Ya se presentó el ${SUBMISSION_STAGES[kind].label} de este expediente.`
          : `El formulario de ${SUBMISSION_STAGES[kind].label} no está disponible.`,
      );
    }
  }

  private scopeOf(context: CaseContext, kind: SanctionSubmissionKind) {
    return submissionScopeOf(context, kind);
  }

  private processIdOf(token: string): string {
    const processId = this.links.processIdOf(token);
    if (!processId) throw new NotFoundException(NOT_FOUND);
    return processId;
  }

  /** El token identifica el proceso; su conjunto sale del propio proceso. */
  private async contextOf(
    token: string,
  ): Promise<CaseContext & { tenantId: string }> {
    const processId = this.processIdOf(token);
    const [row] = await this.dataSource.query<{ tenant_id: string }[]>(
      `SELECT "tenant_id" FROM "sanction_case_files" WHERE "sanction_process_id" = $1`,
      [processId],
    );
    if (!row) throw new NotFoundException(NOT_FOUND);
    const context = await loadCase(
      this.dataSource.manager,
      row.tenant_id,
      processId,
    );
    return { ...context, tenantId: row.tenant_id };
  }
}
