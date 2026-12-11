import { BadRequestException, Injectable } from '@nestjs/common';
import { todayInColombia } from '../../../utils/colombia-date';
import type { AuditActor } from '../../audit/audit-actor';
import { CouncilDecisions } from '../../defense-analysis/council-decisions';
import {
  CouncilDecisionStage,
  DefenseDecisionType,
} from '../../defense-analysis/defense-stage';
import { SanctionProcessAction as A } from '../../sanction-processes/sanction-process-transitions';
import { defenseSummaryOf } from '../../sanction-documents/defense-summary';
import { sanctionClassValues } from '../../sanction-documents/sanction-class-values';
import { formatLongDate } from '../../sanction-documents/template-formatters';
import type { TemplateValues } from '../../sanction-documents/template-variables';
import {
  CaseActs,
  type CouncilActValues,
  councilValues,
} from '../acts/case-acts';
import { judicialDeadlines } from '../case-deadlines';
import { CaseRecipients } from '../case-recipients';
import { CaseUnitOfWork, type CaseWork } from '../case-unit-of-work';
import { SanctionAttachmentOrigin } from '../entities/sanction-attachment.entity';
import { SanctionDocumentKind } from '../entities/sanction-document.entity';
import {
  JudicialRulingOutcome,
  SanctionJudicialRuling,
} from '../entities/sanction-judicial-ruling.entity';
import { SanctionSubmissionKind } from '../entities/sanction-submission.entity';
import type {
  AppealDecisionDto,
  DefenseDecisionDto,
  JudicialInquiryDto,
  JudicialRulingDto,
  NoDefenseResolutionDto,
} from '../dto/sanction-case.dto';
import { type CaseContext, updateCaseFile } from '../flow/case-context';
import { sanctionOutcomeOf } from '../flow/case-template-values';
import {
  type CouncilDecisionRules,
  SanctionFlowRegistry,
} from '../flow/sanction-flow-policy';
import { SanctionAttachments } from '../sanction-attachments.service';
import { SanctionCaseLifecycle } from '../sanction-case-lifecycle';
import { SanctionMessageKind } from '../sanction-message-kind';
import { CaseTimerRunner } from '../timer/case-timer-runner';
import {
  APPEAL_OUTCOMES,
  assertStageOpen,
  type CaseActionResult,
  resultOf,
  submissionOf,
} from './case-action-rules';

/**
 * Fechas judiciales esperadas si el acto se notifica el día en que se expide,
 * con las variables de la sanción que dependen de la fecha de cargue.
 */
const expectedJudicialValues = (
  issuedOn: string,
  context: CaseContext,
): TemplateValues => {
  const expected = judicialDeadlines(issuedOn);
  return {
    judicialDeadline: formatLongDate(expected.judicialDeadline),
    accountingChargeOn: formatLongDate(expected.accountingChargeOn),
    ...sanctionClassValues(
      sanctionOutcomeOf(context.assessment),
      expected.accountingChargeOn,
    ),
  };
};

const councilActOf = (
  dto: DefenseDecisionDto | AppealDecisionDto,
): CouncilActValues => ({
  councilConcept: dto.concept,
  councilMinutesNumber: dto.minutesNumber,
  councilSessionDate: dto.sessionDate,
});

/** Lo que el flujo admite en la decisión sin descargos (400 si no). */
function assertNoDefenseDecision(
  rules: CouncilDecisionRules,
  decision: DefenseDecisionType,
  concept: string | null,
): void {
  if (
    decision === DefenseDecisionType.NotImpose &&
    !rules.noDefenseCanNotImpose
  ) {
    throw new BadRequestException(
      'En este tipo de proceso, sin descargos el Consejo solo puede expedir la resolución de sanción.',
    );
  }
  if (
    !concept &&
    (rules.noDefenseConceptRequired ||
      decision === DefenseDecisionType.NotImpose)
  ) {
    throw new BadRequestException(
      'Este expediente exige el concepto del Consejo también sin descargos: la resolución debe ir motivada.',
    );
  }
}

/**
 * Acciones del Consejo de Administración sobre el expediente (IPA y PSC):
 * decisiones sobre descargos y reposición, impugnación judicial y su fallo.
 * Cada una valida el estado, registra la decisión, expide los actos y los
 * notifica en una sola transacción.
 */
@Injectable()
export class CouncilCaseActions {
  constructor(
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly lifecycle: SanctionCaseLifecycle,
    private readonly decisions: CouncilDecisions,
    private readonly acts: CaseActs,
    private readonly recipients: CaseRecipients,
    private readonly attachments: SanctionAttachments,
    private readonly timer: CaseTimerRunner,
    private readonly flows: SanctionFlowRegistry,
  ) {}

  /** Paso 3.4.1: el Consejo decide sobre los descargos presentados. */
  decideDefense(
    tenantId: string,
    processId: string,
    dto: DefenseDecisionDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        assertStageOpen(context, todayInColombia());
        const impose = dto.decision === DefenseDecisionType.Impose;
        await this.lifecycle.transition(
          work.manager,
          context.process,
          impose ? A.SanctionImposed : A.SanctionNotImposed,
          actor,
        );
        await this.recordDecision(
          work,
          context,
          CouncilDecisionStage.Defense,
          dto,
          actor,
        );
        const defense = await submissionOf(
          work.manager,
          context,
          SanctionSubmissionKind.Defense,
        );
        const council = councilActOf(dto);
        const values = {
          defenseStatement: defense?.statement,
          defenseSummary: defenseSummaryOf(
            defense?.statement,
            context.caseFile.defenseDeadline,
          ),
        };
        if (impose) {
          await this.acts.sendSanctionResolution(
            work,
            context,
            SanctionDocumentKind.SanctionResolutionWithDefense,
            council,
            values,
          );
        } else {
          await this.acts.sendNoSanctionResolution(
            work,
            context,
            council,
            values,
            'El Consejo de Administración decidió no imponer la sanción tras analizar los descargos.',
          );
        }
        return resultOf(context);
      },
    );
  }

  /**
   * Paso 3.4.2: sin descargos, el Consejo registra el acta y se expide la
   * resolución. Según el flujo (PSC), la motiva con su concepto (CA-15) y
   * puede no imponer la sanción por falta de mérito.
   */
  resolveWithoutDefense(
    tenantId: string,
    processId: string,
    dto: NoDefenseResolutionDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        const decision = dto.decision ?? DefenseDecisionType.Impose;
        const concept = dto.concept?.trim() || null;
        assertNoDefenseDecision(
          this.flows.councilRulesOf(context.process.type),
          decision,
          concept,
        );
        assertStageOpen(context, todayInColombia());
        const impose = decision === DefenseDecisionType.Impose;
        await this.lifecycle.transition(
          work.manager,
          context.process,
          impose ? A.NoDefenseResolved : A.SanctionNotImposed,
          actor,
        );
        await this.decisions.record(
          work.manager,
          {
            tenantId,
            processId,
            stage: CouncilDecisionStage.NoDefense,
            decision,
            concept,
            minutesNumber: dto.minutesNumber,
            sessionDate: dto.sessionDate,
            analysisId: null,
            notes: dto.notes ?? null,
          },
          actor,
        );
        const council: CouncilActValues = {
          councilConcept: concept,
          councilMinutesNumber: dto.minutesNumber,
          councilSessionDate: dto.sessionDate,
        };
        if (impose) {
          await this.acts.sendSanctionResolution(
            work,
            context,
            SanctionDocumentKind.SanctionResolutionWithoutDefense,
            council,
          );
        } else {
          await this.acts.sendNoSanctionResolution(
            work,
            context,
            council,
            {
              defenseSummary: defenseSummaryOf(
                null,
                context.caseFile.defenseDeadline,
              ),
            },
            'El Consejo de Administración decidió no imponer la sanción: las pruebas no acreditan el hecho.',
          );
        }
        return resultOf(context);
      },
    );
  }

  /**
   * Paso 3.4.1.1.1: el Consejo resuelve el recurso de reposición. Si lo
   * rechaza, el mes para acudir al juez corre desde la notificación de esta
   * respuesta: hasta entonces el plazo queda sin fecha (lo fija
   * `CaseNotifiedListener`) y el documento lleva la fecha esperada.
   */
  decideAppeal(
    tenantId: string,
    processId: string,
    dto: AppealDecisionDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        const today = todayInColombia();
        assertStageOpen(context, today);
        const dismissed = dto.decision === DefenseDecisionType.DismissAppeal;
        await this.lifecycle.transition(
          work.manager,
          context.process,
          dismissed ? A.AppealDismissed : A.AppealGranted,
          actor,
        );
        await this.recordDecision(
          work,
          context,
          CouncilDecisionStage.Appeal,
          dto,
          actor,
        );
        const appeal = await submissionOf(
          work.manager,
          context,
          SanctionSubmissionKind.Appeal,
        );
        if (dismissed) {
          await updateCaseFile(work.manager, context, {
            appealOutcome: APPEAL_OUTCOMES.appealDismissed,
            judicialDeadline: null,
            accountingChargeOn: null,
          });
        }
        const expected = dismissed
          ? expectedJudicialValues(today, context)
          : {};
        const decision = await this.acts.issue(
          work,
          context,
          dismissed
            ? SanctionDocumentKind.AppealDismissed
            : SanctionDocumentKind.AppealGranted,
          {
            ...councilValues(councilActOf(dto)),
            appealStatement: appeal?.statement,
            ...expected,
          },
        );
        await this.acts.notifyDocument(
          work,
          context,
          decision,
          SanctionMessageKind.AppealDecision,
          { values: expected },
        );
        if (!dismissed) {
          await this.acts.closeRevoked(
            work,
            context,
            'El Consejo de Administración aceptó el recurso de reposición (hecho probado) y revocó la sanción.',
          );
        }
        return resultOf(context);
      },
    );
  }

  /** Paso 3.5.1: ¿el infractor acudió al juez civil? */
  answerJudicialInquiry(
    tenantId: string,
    processId: string,
    { filed }: JudicialInquiryDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        await this.lifecycle.transition(
          work.manager,
          context.process,
          filed ? A.JudicialFiled : A.JudicialNotFiled,
          actor,
        );
        if (filed) {
          await this.acts.notifyStaff(
            work,
            context,
            await this.recipients.administratorsOf(work.manager, tenantId),
            SanctionMessageKind.StatusNotice,
            {
              subject: `Expediente ${context.process.code}: suspendido por impugnación judicial`,
              title: 'Expediente suspendido por impugnación judicial',
              paragraphs: [
                'El propietario impugnó la sanción ante el juez civil. El expediente queda suspendido hasta que el Consejo registre el fallo; mientras tanto no se puede cargar en contabilidad.',
              ],
            },
          );
          return resultOf(context);
        }
        await updateCaseFile(work.manager, context, {
          appealOutcome:
            context.caseFile.appealOutcome ?? APPEAL_OUTCOMES.noAppeal,
        });
        await this.timer.settleFirmness(work, context, todayInColombia());
        return resultOf(context);
      },
    );
  }

  /** Paso 3.5.3: registro del fallo judicial con su soporte. */
  recordJudicialRuling(
    tenantId: string,
    processId: string,
    dto: JudicialRulingDto,
    actor: AuditActor,
  ): Promise<CaseActionResult> {
    return this.unitOfWork.onCase(
      tenantId,
      processId,
      async (work, context) => {
        const confirms = dto.outcome === JudicialRulingOutcome.Confirms;
        await this.lifecycle.transition(
          work.manager,
          context.process,
          confirms ? A.RulingConfirms : A.RulingAnnuls,
          actor,
        );
        const support = await this.attachments.requireUploaded(
          work.manager,
          { tenantId, processId, origin: SanctionAttachmentOrigin.Judicial },
          dto.attachmentId,
        );
        await work.manager.getRepository(SanctionJudicialRuling).insert({
          tenantId,
          sanctionProcessId: processId,
          outcome: dto.outcome,
          attachmentId: support.id,
          recordedById: actor.actorUserId,
        });

        if (confirms) {
          await updateCaseFile(work.manager, context, {
            appealOutcome: APPEAL_OUTCOMES.rulingConfirms,
          });
          // La fecha de cargue ya pasó: la orden sale desde el registro del fallo.
          await this.timer.settleFirmness(work, context, todayInColombia());
          return resultOf(context);
        }

        await this.acts.closeRevoked(
          work,
          context,
          'El juez civil anuló la sanción.',
        );
        await this.acts.notifyRespondents(
          work,
          context,
          SanctionMessageKind.Closure,
          {
            subject: `Proceso sancionatorio ${context.process.code}: expediente cerrado`,
            title: 'Cierre del expediente',
            paragraphs: [
              `El fallo judicial anuló la sanción. El expediente se cerró el ${formatLongDate(todayInColombia())} y no se realizará ningún cobro.`,
            ],
          },
        );
        return resultOf(context);
      },
    );
  }

  private async recordDecision(
    work: CaseWork,
    context: CaseContext,
    stage: CouncilDecisionStage,
    dto: DefenseDecisionDto | AppealDecisionDto,
    actor: AuditActor,
  ): Promise<void> {
    await this.decisions.record(
      work.manager,
      {
        tenantId: work.tenantId,
        processId: context.process.id,
        stage,
        decision: dto.decision,
        concept: dto.concept,
        minutesNumber: dto.minutesNumber,
        sessionDate: dto.sessionDate,
        analysisId: dto.analysisId ?? null,
        notes: dto.notes ?? null,
      },
      actor,
    );
  }
}
