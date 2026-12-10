import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ToQueryList } from '../../../shared/http/transforms';
import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import {
  ConciliationRequirement,
  FineBase,
  FineModifierKind,
  MeasureExecution,
  FineRuleOrigin,
  FineSanctionKind,
  FineUnit,
  RecidivismScope,
  RecidivismSubject,
  ROUNDING_MULTIPLES,
  RoundingMode,
} from '../rules/fine-rule';

export const FINE_TEXT_LIMITS = {
  key: 60,
  name: 150,
  description: 2_000,
  basis: 500,
  justification: 5_000,
  excerpt: 5_000,
  reference: 100,
  rules: 100,
  modifiers: 30,
  steps: 20,
  citations: 30,
} as const;

/** Misma forma que `normalizeRuleKey`: minúsculas, números y guiones. */
const RULE_KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const KEY_MESSAGE =
  'La clave usa minúsculas, números y guiones (p. ej. «ruido-nocturno»).';

export class AssemblyScopeQueryDto {
  /** Sin asamblea = tabla del conjunto. */
  @IsOptional()
  @IsUUID('all', { message: 'La asamblea no es válida.' })
  assemblyId?: string;
}

export class RequestFineScheduleProposalDto extends AssemblyScopeQueryDto {}

export class FineCitationDto {
  @IsString()
  @Matches(/^D\d+$/, {
    message: 'La cita debe referirse a un documento D1, D2...',
  })
  documentLabel: string;

  @IsUUID('all')
  documentId: string;

  @IsOptional()
  @IsString()
  @MaxLength(FINE_TEXT_LIMITS.name)
  documentName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(FINE_TEXT_LIMITS.reference)
  article?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(FINE_TEXT_LIMITS.reference)
  numeral?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(FINE_TEXT_LIMITS.reference)
  page?: string | null;

  @IsString()
  @IsNotEmpty()
  @MaxLength(FINE_TEXT_LIMITS.excerpt)
  excerpt: string;
}

export class FineConductDto {
  @IsString()
  @IsNotEmpty({ message: 'Nombra la conducta.' })
  @MaxLength(FINE_TEXT_LIMITS.name)
  name: string;

  @IsString()
  @IsNotEmpty({ message: 'Describe la conducta.' })
  @MaxLength(FINE_TEXT_LIMITS.description)
  description: string;
}

export class NonPecuniaryMeasureDto {
  @IsString()
  @IsNotEmpty({ message: 'Describe la medida no pecuniaria.' })
  @MaxLength(FINE_TEXT_LIMITS.name)
  description: string;

  @IsEnum(MeasureExecution)
  execution: MeasureExecution;
}

/** Escalón en dinero (`value` y `unit`) o medida no pecuniaria (`measure`), nunca ambos. */
export class FineStepDto {
  @IsInt()
  @Min(1)
  @Max(99)
  fromOccurrence: number;

  @ValidateIf((step: FineStepDto) => !step.measure)
  @IsNumber({ maxDecimalPlaces: 4 })
  @IsPositive({ message: 'El valor debe ser mayor que cero.' })
  @Max(1_000_000_000)
  value?: number;

  @ValidateIf((step: FineStepDto) => !step.measure)
  @IsEnum(FineUnit)
  unit?: FineUnit;

  @IsOptional()
  @ValidateNested()
  @Type(() => NonPecuniaryMeasureDto)
  measure?: NonPecuniaryMeasureDto;
}

export class FineConciliationConditionsDto {
  @IsBoolean()
  onlyWithAffectedParty: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(99)
  upToOccurrence?: number | null;
}

export class FineConciliationDto {
  @IsEnum(ConciliationRequirement)
  requirement: ConciliationRequirement;

  @ValidateNested()
  @Type(() => FineConciliationConditionsDto)
  conditions: FineConciliationConditionsDto;

  @IsArray()
  @ArrayMaxSize(FINE_TEXT_LIMITS.citations)
  @ValidateNested({ each: true })
  @Type(() => FineCitationDto)
  citations: FineCitationDto[];
}

export class FineRecidivismDto {
  @IsInt()
  @Min(1)
  @Max(120)
  windowMonths: number;

  @IsEnum(RecidivismSubject)
  subject: RecidivismSubject;

  @IsEnum(RecidivismScope)
  scope: RecidivismScope;
}

export class FineModifierDto {
  @IsString()
  @Matches(RULE_KEY, { message: KEY_MESSAGE })
  @MaxLength(FINE_TEXT_LIMITS.key)
  key: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(FINE_TEXT_LIMITS.name)
  label: string;

  @IsEnum(FineModifierKind)
  kind: FineModifierKind;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(100)
  percent: number;

  @IsArray()
  @ArrayMaxSize(FINE_TEXT_LIMITS.citations)
  @ValidateNested({ each: true })
  @Type(() => FineCitationDto)
  citations: FineCitationDto[];
}

export class FineAmountLimitDto {
  @IsNumber({ maxDecimalPlaces: 4 })
  @IsPositive()
  @Max(1_000_000_000)
  value: number;

  @IsEnum(FineUnit)
  unit: FineUnit;
}

export class FineRoundingDto {
  @IsEnum(RoundingMode)
  mode: RoundingMode;

  @IsIn([...ROUNDING_MULTIPLES])
  multiple: (typeof ROUNDING_MULTIPLES)[number];
}

export class FineRuleDto {
  @IsString()
  @Matches(RULE_KEY, { message: KEY_MESSAGE })
  @MaxLength(FINE_TEXT_LIMITS.key)
  key: string;

  @IsEnum(SanctionProcessType)
  processType: SanctionProcessType;

  @IsOptional()
  @ValidateNested()
  @Type(() => FineConductDto)
  conduct?: FineConductDto | null;

  @IsEnum(FineSanctionKind)
  sanctionKind: FineSanctionKind;

  @IsOptional()
  @IsEnum(FineBase)
  base?: FineBase | null;

  @IsArray()
  @ArrayMaxSize(FINE_TEXT_LIMITS.steps)
  @ValidateNested({ each: true })
  @Type(() => FineStepDto)
  steps: FineStepDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => FineRecidivismDto)
  recidivism?: FineRecidivismDto | null;

  @IsArray()
  @ArrayMaxSize(FINE_TEXT_LIMITS.modifiers)
  @ValidateNested({ each: true })
  @Type(() => FineModifierDto)
  modifiers: FineModifierDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => FineAmountLimitDto)
  cap?: FineAmountLimitDto | null;

  @IsOptional()
  @ValidateNested()
  @Type(() => FineRoundingDto)
  rounding?: FineRoundingDto | null;

  @IsOptional()
  @IsString()
  @MaxLength(FINE_TEXT_LIMITS.basis)
  basis?: string | null;

  @IsArray()
  @ArrayMaxSize(FINE_TEXT_LIMITS.citations)
  @ValidateNested({ each: true })
  @Type(() => FineCitationDto)
  citations: FineCitationDto[];

  /** Solo PSC (obligatoria en convivencia); en IPA se omite o va en `null`. */
  @IsOptional()
  @ValidateNested()
  @Type(() => FineConciliationDto)
  conciliation?: FineConciliationDto | null;

  @IsEnum(FineRuleOrigin)
  origin: FineRuleOrigin;
}

export class ConfirmFineScheduleDto extends AssemblyScopeQueryDto {
  /** Propuesta del agente de la que sale la tabla; sin ella, las reglas son del administrador. */
  @IsOptional()
  @IsUUID('all', { message: 'La propuesta no es válida.' })
  proposalId?: string;

  @IsArray()
  @ArrayMaxSize(FINE_TEXT_LIMITS.rules)
  @ValidateNested({ each: true })
  @Type(() => FineRuleDto)
  rules: FineRuleDto[];

  /** Obligatoria si la propuesta reportó conflictos entre documentos. */
  @IsOptional()
  @IsString()
  @MaxLength(FINE_TEXT_LIMITS.justification)
  justification?: string;
}

export class ConfirmFineClassificationDto {
  /** Propuesta del agente en la que se apoya; sin ella, la clasificación es manual. */
  @IsOptional()
  @IsUUID('all', { message: 'La clasificación no es válida.' })
  classificationId?: string;

  @IsString()
  @Matches(RULE_KEY, { message: 'Elige una conducta del catálogo.' })
  conductKey: string;

  @IsArray()
  @ArrayMaxSize(FINE_TEXT_LIMITS.modifiers)
  @IsString({ each: true })
  modifierKeys: string[];

  /** Obligatoria si se aparta de la propuesta del agente o no la hay. */
  @IsOptional()
  @IsString()
  @MaxLength(FINE_TEXT_LIMITS.justification)
  justification?: string;
}

export class ClassificationOptionsQueryDto {
  /** Propuesta del agente cuya versión de la tabla se usa; sin ella, la vigente. */
  @IsOptional()
  @IsUUID('all', { message: 'La clasificación no es válida.' })
  classificationId?: string;
}

/** Combinación de conducta y modificadores que el Consejo está por confirmar. */
export class ClassificationSimulationQueryDto extends ClassificationOptionsQueryDto {
  @IsString()
  @Matches(RULE_KEY, { message: 'Elige una conducta del catálogo.' })
  conductKey: string;

  @IsOptional()
  @ToQueryList()
  @ArrayMaxSize(FINE_TEXT_LIMITS.modifiers)
  @IsString({ each: true })
  modifierKeys?: string[];
}
