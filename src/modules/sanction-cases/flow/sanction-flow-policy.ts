import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { CaseNoticeEmails } from '../../sanction-documents/case-emails';
import type {
  SanctionPdfTemplate,
  SanctionTemplateSet,
} from '../../sanction-documents/pdf-templates/pdf-template';
import type { TemplateValues } from '../../sanction-documents/template-variables';
import type { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { SanctionDocumentKind } from '../entities/sanction-document.entity';
import type { CaseContext } from './case-context';

/** Reglas de la decisión del Consejo que dependen del tipo de proceso. */
export interface CouncilDecisionRules {
  /** Sin descargos, la resolución va motivada con el concepto del Consejo (PSC, CA-15). */
  noDefenseConceptRequired: boolean;
  /** Sin descargos, el Consejo puede no imponer la sanción por falta de mérito (PSC). */
  noDefenseCanNotImpose: boolean;
}

/** IPA: sin descargos el Consejo solo registra el acta y expide la sanción. */
export const DEFAULT_COUNCIL_RULES: CouncilDecisionRules = {
  noDefenseConceptRequired: false,
  noDefenseCanNotImpose: false,
};

/**
 * Lo propio de cada tipo de proceso (IPA, PSC) para el motor común del
 * expediente: su juego de plantillas PDF, los cuerpos de los correos de sus
 * actos y, si las tiene, sus variables propias (en PSC, el hecho y la
 * conducta). Cada flujo la registra en `SanctionFlowRegistry` desde su
 * `onModuleInit`.
 */
export interface SanctionFlowPolicy {
  processType: SanctionProcessType;
  templates: SanctionTemplateSet;
  emails: CaseNoticeEmails;
  /**
   * Variables del flujo que se suman a las del expediente en todos sus actos
   * y correos. Se leen con el `manager` de la transacción del acto.
   */
  caseValues?: (
    manager: EntityManager,
    context: CaseContext,
  ) => Promise<TemplateValues>;
  /** Sin ellas, las de IPA (`DEFAULT_COUNCIL_RULES`). */
  councilRules?: CouncilDecisionRules;
}

@Injectable()
export class SanctionFlowRegistry {
  private readonly policies = new Map<
    SanctionProcessType,
    SanctionFlowPolicy
  >();

  register(policy: SanctionFlowPolicy): void {
    this.policies.set(policy.processType, policy);
  }

  has(type: SanctionProcessType): boolean {
    return this.policies.has(type);
  }

  /** 409 si el tipo de proceso aún no tiene flujo. */
  policyOf(type: SanctionProcessType): SanctionFlowPolicy {
    const policy = this.policies.get(type);
    if (!policy) {
      throw new ConflictException(
        'Este tipo de proceso todavía no tiene un flujo disponible.',
      );
    }
    return policy;
  }

  councilRulesOf(type: SanctionProcessType): CouncilDecisionRules {
    return this.policyOf(type).councilRules ?? DEFAULT_COUNCIL_RULES;
  }

  templateOf(
    type: SanctionProcessType,
    kind: SanctionDocumentKind,
  ): SanctionPdfTemplate {
    const template = this.policyOf(type).templates[kind];
    if (!template) {
      throw new ConflictException(
        'Este tipo de proceso no expide ese documento.',
      );
    }
    return template;
  }
}
