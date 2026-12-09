import type { LlmOutputSchema } from '../../../shared/ai';
import type {
  LabeledSource,
  VerifiedCitation,
} from '../../ai-context/agent-kit/labeled-sources';
import {
  arrayOf,
  booleanField,
  CITATION_JSON_SCHEMA,
  citationOf,
  enumField,
  flag,
  list,
  type NormativeCitation,
  nullableEnumField,
  nullableNumber,
  nullableString,
  oneOf,
  optionalNumber,
  optionalOneOf,
  optionalText,
  record,
  stringField,
  strictObject,
  text,
} from '../../ai-context/agent-kit/structured-output';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  ConciliationRequirement,
  FineBase,
  FineModifierKind,
  MeasureExecution,
  FineSanctionKind,
  FineUnit,
  RecidivismScope,
  RecidivismSubject,
  RoundingMode,
} from '../rules/fine-rule';

/**
 * Regla tal como la propone el agente: los campos que la norma no define
 * quedan en `null` (vacíos) y los lista `gaps`. No se puede tasar con ella
 * hasta que el administrador la complete y la confirme.
 */
export interface ProposedFineRule<C = NormativeCitation> {
  key: string;
  processType: SanctionProcessType;
  conductName: string | null;
  conductDescription: string | null;
  sanctionKind: FineSanctionKind;
  base: FineBase | null;
  /**
   * Un escalón es en dinero (`value` y `unit`) o una medida no pecuniaria
   * (`measureDescription` y `measureExecution`), solo en PSC.
   */
  steps: {
    fromOccurrence: number;
    value: number | null;
    unit: FineUnit | null;
    measureDescription: string | null;
    measureExecution: MeasureExecution | null;
  }[];
  recidivism: {
    windowMonths: number | null;
    subject: RecidivismSubject | null;
    scope: RecidivismScope | null;
  };
  modifiers: {
    key: string;
    label: string;
    kind: FineModifierKind;
    percent: number | null;
    citations: C[];
  }[];
  cap: { value: number | null; unit: FineUnit | null };
  rounding: { mode: RoundingMode | null; multiple: number | null };
  citations: C[];
  /** Solo PSC; en IPA, `requirement` es `null`. */
  conciliation: ProposedConciliation<C>;
}

export interface ProposedConciliation<C = NormativeCitation> {
  requirement: ConciliationRequirement | null;
  onlyWithAffectedParty: boolean;
  upToOccurrence: number | null;
  citations: C[];
}

export interface ProposalGap {
  ruleKey: string | null;
  field: string;
  description: string;
}

/** Ambigüedad o contradicción entre documentos, con las citas de cada lado. */
export interface ProposalFinding<C = NormativeCitation> {
  ruleKey: string | null;
  description: string;
  citations: C[];
}

export interface FineScheduleProposalOutput<C = NormativeCitation> {
  summary: string;
  rules: ProposedFineRule<C>[];
  gaps: ProposalGap[];
  ambiguities: ProposalFinding<C>[];
  conflicts: ProposalFinding<C>[];
}

/** Regla verificada: `verified = false` si ninguna de sus citas resultó válida. */
export type VerifiedProposedRule = ProposedFineRule<VerifiedCitation> & {
  verified: boolean;
};

/** Propuesta verificada contra los documentos que recibió el modelo. */
export interface VerifiedScheduleProposal extends Omit<
  FineScheduleProposalOutput<VerifiedCitation>,
  'rules'
> {
  rules: VerifiedProposedRule[];
  /** Avisos del sistema (citas descartadas, reglas sin cita). */
  notices: string[];
  /** Correcciones del sistema sobre la respuesta del modelo. */
  adjustments: string[];
}

export interface ScheduleProposalRun {
  proposal: VerifiedScheduleProposal;
  sources: LabeledSource[];
}

const citations = arrayOf(CITATION_JSON_SCHEMA);
const finding = strictObject({
  ruleKey: nullableString,
  description: stringField,
  citations,
});

/** Esquema compatible con el modo estricto de Anthropic y OpenAI. */
export const FINE_SCHEDULE_PROPOSAL_SCHEMA: LlmOutputSchema = {
  name: 'fine_schedule_proposal',
  jsonSchema: strictObject({
    summary: stringField,
    rules: arrayOf(
      strictObject({
        key: stringField,
        processType: enumField(Object.values(SanctionProcessType)),
        conductName: nullableString,
        conductDescription: nullableString,
        sanctionKind: enumField(Object.values(FineSanctionKind)),
        base: nullableEnumField(Object.values(FineBase)),
        steps: arrayOf(
          strictObject({
            fromOccurrence: { type: 'integer' },
            value: nullableNumber,
            unit: nullableEnumField(Object.values(FineUnit)),
            measureDescription: nullableString,
            measureExecution: nullableEnumField(
              Object.values(MeasureExecution),
            ),
          }),
        ),
        recidivism: strictObject({
          windowMonths: nullableNumber,
          subject: nullableEnumField(Object.values(RecidivismSubject)),
          scope: nullableEnumField(Object.values(RecidivismScope)),
        }),
        modifiers: arrayOf(
          strictObject({
            key: stringField,
            label: stringField,
            kind: enumField(Object.values(FineModifierKind)),
            percent: nullableNumber,
            citations,
          }),
        ),
        cap: strictObject({
          value: nullableNumber,
          unit: nullableEnumField(Object.values(FineUnit)),
        }),
        rounding: strictObject({
          mode: nullableEnumField(Object.values(RoundingMode)),
          multiple: nullableNumber,
        }),
        citations,
        conciliation: strictObject({
          requirement: nullableEnumField(
            Object.values(ConciliationRequirement),
          ),
          onlyWithAffectedParty: booleanField,
          upToOccurrence: nullableNumber,
          citations,
        }),
      }),
    ),
    gaps: arrayOf(
      strictObject({
        ruleKey: nullableString,
        field: stringField,
        description: stringField,
      }),
    ),
    ambiguities: arrayOf(finding),
    conflicts: arrayOf(finding),
  }),
};

// ── Validación de la salida ──

const findingOf = (value: unknown, path: string): ProposalFinding => {
  const json = record(value, path);
  return {
    ruleKey: optionalText(json.ruleKey, `${path}.ruleKey`),
    description: text(json.description, `${path}.description`),
    citations: list(json.citations, `${path}.citations`, citationOf),
  };
};

const ruleOf = (value: unknown, path: string): ProposedFineRule => {
  const json = record(value, path);
  const recidivism = record(json.recidivism, `${path}.recidivism`);
  const cap = record(json.cap, `${path}.cap`);
  const rounding = record(json.rounding, `${path}.rounding`);
  return {
    key: text(json.key, `${path}.key`),
    processType: oneOf(
      Object.values(SanctionProcessType),
      json.processType,
      `${path}.processType`,
    ),
    conductName: optionalText(json.conductName, `${path}.conductName`),
    conductDescription: optionalText(
      json.conductDescription,
      `${path}.conductDescription`,
    ),
    sanctionKind: oneOf(
      Object.values(FineSanctionKind),
      json.sanctionKind,
      `${path}.sanctionKind`,
    ),
    base: optionalOneOf(Object.values(FineBase), json.base, `${path}.base`),
    steps: list(json.steps, `${path}.steps`, (entry, stepPath) => {
      const step = record(entry, stepPath);
      const fromOccurrence = optionalNumber(
        step.fromOccurrence,
        `${stepPath}.fromOccurrence`,
      );
      return {
        fromOccurrence:
          fromOccurrence !== null && Number.isInteger(fromOccurrence)
            ? fromOccurrence
            : 1,
        value: optionalNumber(step.value, `${stepPath}.value`),
        unit: optionalOneOf(
          Object.values(FineUnit),
          step.unit,
          `${stepPath}.unit`,
        ),
        measureDescription: optionalText(
          step.measureDescription,
          `${stepPath}.measureDescription`,
        ),
        measureExecution: optionalOneOf(
          Object.values(MeasureExecution),
          step.measureExecution,
          `${stepPath}.measureExecution`,
        ),
      };
    }),
    recidivism: {
      windowMonths: optionalNumber(
        recidivism.windowMonths,
        `${path}.recidivism.windowMonths`,
      ),
      subject: optionalOneOf(
        Object.values(RecidivismSubject),
        recidivism.subject,
        `${path}.recidivism.subject`,
      ),
      scope: optionalOneOf(
        Object.values(RecidivismScope),
        recidivism.scope,
        `${path}.recidivism.scope`,
      ),
    },
    modifiers: list(json.modifiers, `${path}.modifiers`, (entry, modPath) => {
      const modifier = record(entry, modPath);
      return {
        key: text(modifier.key, `${modPath}.key`),
        label: text(modifier.label, `${modPath}.label`),
        kind: oneOf(
          Object.values(FineModifierKind),
          modifier.kind,
          `${modPath}.kind`,
        ),
        percent: optionalNumber(modifier.percent, `${modPath}.percent`),
        citations: list(modifier.citations, `${modPath}.citations`, citationOf),
      };
    }),
    cap: {
      value: optionalNumber(cap.value, `${path}.cap.value`),
      unit: optionalOneOf(
        Object.values(FineUnit),
        cap.unit,
        `${path}.cap.unit`,
      ),
    },
    rounding: {
      mode: optionalOneOf(
        Object.values(RoundingMode),
        rounding.mode,
        `${path}.rounding.mode`,
      ),
      multiple: optionalNumber(rounding.multiple, `${path}.rounding.multiple`),
    },
    citations: list(json.citations, `${path}.citations`, citationOf),
    conciliation: conciliationOf(json.conciliation, `${path}.conciliation`),
  };
};

const conciliationOf = (value: unknown, path: string): ProposedConciliation => {
  const json = record(value, path);
  const upToOccurrence = optionalNumber(
    json.upToOccurrence,
    `${path}.upToOccurrence`,
  );
  return {
    requirement: optionalOneOf(
      Object.values(ConciliationRequirement),
      json.requirement,
      `${path}.requirement`,
    ),
    onlyWithAffectedParty: flag(
      json.onlyWithAffectedParty,
      `${path}.onlyWithAffectedParty`,
    ),
    upToOccurrence:
      upToOccurrence !== null && Number.isInteger(upToOccurrence)
        ? upToOccurrence
        : null,
    citations: list(json.citations, `${path}.citations`, citationOf),
  };
};

/** Valida la salida del modelo contra `FINE_SCHEDULE_PROPOSAL_SCHEMA`. */
export function parseFineScheduleProposal(
  raw: unknown,
): FineScheduleProposalOutput {
  const json = record(raw, 'propuesta');
  return {
    summary: text(json.summary, 'summary'),
    rules: list(json.rules, 'rules', ruleOf),
    gaps: list(json.gaps, 'gaps', (entry, path) => {
      const gap = record(entry, path);
      return {
        ruleKey: optionalText(gap.ruleKey, `${path}.ruleKey`),
        field: text(gap.field, `${path}.field`),
        description: text(gap.description, `${path}.description`),
      };
    }),
    ambiguities: list(json.ambiguities, 'ambiguities', findingOf),
    conflicts: list(json.conflicts, 'conflicts', findingOf),
  };
}
