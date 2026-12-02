import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Trim } from './transforms';

export const REASON_MAX_LENGTH = 500;

/** Motivo obligatorio de una revocación o un cambio de estado (queda en la auditoría). */
export class ReasonDto {
  @Trim()
  @IsString({ message: 'Indica el motivo.' })
  @IsNotEmpty({ message: 'Indica el motivo.' })
  @MaxLength(REASON_MAX_LENGTH, {
    message: `El motivo no puede superar ${REASON_MAX_LENGTH} caracteres.`,
  })
  reason: string;
}
