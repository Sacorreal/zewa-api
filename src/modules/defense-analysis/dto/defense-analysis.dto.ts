import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { DefenseDecisionType } from '../entities/defense-decision.entity';

export const DEFENSE_TEXT_LIMITS = { comment: 20_000, notes: 5_000 } as const;

export class ReviseDefenseCommentDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el comentario.' })
  @MaxLength(DEFENSE_TEXT_LIMITS.comment)
  comment: string;
}

export class RecordDefenseDecisionDto {
  /** Análisis en el que se apoya la decisión. */
  @IsUUID('all', { message: 'Elige el análisis de descargos.' })
  analysisId: string;

  @IsEnum(DefenseDecisionType, {
    message: 'Indica si el Consejo impuso o no la sanción.',
  })
  decision: DefenseDecisionType;

  @IsOptional()
  @IsString()
  @MaxLength(DEFENSE_TEXT_LIMITS.notes)
  notes?: string;
}
