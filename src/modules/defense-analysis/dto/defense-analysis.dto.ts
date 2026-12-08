import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { DefenseStage } from '../defense-stage';

export const DEFENSE_TEXT_LIMITS = { comment: 20_000, notes: 5_000 } as const;

export class ReviseDefenseCommentDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el comentario.' })
  @MaxLength(DEFENSE_TEXT_LIMITS.comment)
  comment: string;
}

export class StartDefenseAnalysisDto {
  /** Escrito que se analiza; por defecto, los descargos. */
  @IsOptional()
  @IsEnum(DefenseStage, {
    message: 'Indica si se analizan los descargos o el recurso.',
  })
  stage: DefenseStage = DefenseStage.Defense;
}
