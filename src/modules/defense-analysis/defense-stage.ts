/** Etapa del proceso cuyo escrito analiza el agente. */
export enum DefenseStage {
  /** Descargos contra la citación. */
  Defense = 'DEFENSE',
  /** Recurso de reposición contra la resolución de sanción. */
  Appeal = 'APPEAL',
}

export const DEFENSE_STAGE_LABELS: Record<DefenseStage, string> = {
  [DefenseStage.Defense]: 'descargos',
  [DefenseStage.Appeal]: 'recurso de reposición',
};

/** Etapa del proceso en la que decide el Consejo. */
export enum CouncilDecisionStage {
  /** Sobre los descargos presentados. */
  Defense = 'DEFENSE',
  /** Sin descargos: el Consejo expide la resolución. */
  NoDefense = 'NO_DEFENSE',
  /** Sobre el recurso de reposición. */
  Appeal = 'APPEAL',
}

export enum DefenseDecisionType {
  Impose = 'IMPOSE',
  NotImpose = 'NOT_IMPOSE',
  /** Reposición con argumentos insuficientes: confirma la sanción. */
  DismissAppeal = 'DISMISS_APPEAL',
  /** Reposición con hecho probado: revoca la sanción. */
  GrantAppeal = 'GRANT_APPEAL',
}

/** Decisiones admitidas en cada etapa. */
export const DECISIONS_BY_STAGE: Record<
  CouncilDecisionStage,
  readonly DefenseDecisionType[]
> = {
  [CouncilDecisionStage.Defense]: [
    DefenseDecisionType.Impose,
    DefenseDecisionType.NotImpose,
  ],
  // No imponer sin descargos solo si el flujo lo admite (PSC, falta de mérito).
  [CouncilDecisionStage.NoDefense]: [
    DefenseDecisionType.Impose,
    DefenseDecisionType.NotImpose,
  ],
  [CouncilDecisionStage.Appeal]: [
    DefenseDecisionType.DismissAppeal,
    DefenseDecisionType.GrantAppeal,
  ],
};

/** Etapa de la decisión del Consejo que resuelve el escrito de cada etapa. */
export const decisionStageOf = (stage: DefenseStage): CouncilDecisionStage =>
  stage === DefenseStage.Appeal
    ? CouncilDecisionStage.Appeal
    : CouncilDecisionStage.Defense;
