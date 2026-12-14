import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { Trim, TrimToNull } from '../../../../shared/http/transforms';
import { IsCalendarDate } from '../../../../shared/http/validators/is-calendar-date.validator';
import { CLOCK_TIME_PATTERN } from '../../incident-time';
import {
  COMMITTEE_OUTCOMES,
  type CommitteeOutcome,
  CONCILIATION_LIMITS,
} from '../conciliation-rules';

/** Habilitar o deshabilitar la etapa de conciliación previa del conjunto. */
export class UpdateConciliationStageDto {
  @IsBoolean({ message: 'Indica si la etapa queda habilitada.' })
  enabled: boolean;
}

/** Programación (o reprogramación) de la audiencia de conciliación. */
export class ScheduleConciliationHearingDto {
  @IsCalendarDate()
  date: string;

  @Matches(CLOCK_TIME_PATTERN, {
    message: 'La hora debe tener el formato HH:MM.',
  })
  time: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Indica el lugar o el enlace de la reunión.' })
  @MaxLength(CONCILIATION_LIMITS.place)
  place: string;
}

/** Resultado que registra el comité, con el acta o el escrito de renuncia. */
export class RecordConciliationOutcomeDto {
  @IsIn(COMMITTEE_OUTCOMES, { message: 'Indica el resultado.' })
  outcome: CommitteeOutcome;

  @IsUUID('all', {
    message: 'Adjunta el acta de la audiencia o el escrito de renuncia.',
  })
  recordAttachmentId: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CONCILIATION_LIMITS.commitments)
  @IsString({ each: true })
  @MaxLength(CONCILIATION_LIMITS.commitment, { each: true })
  @Type(() => String)
  commitments?: string[];
}

export class ConciliationWaiverTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token: string;
}

/** Renuncia del investigado por el formulario público. */
export class WaiveConciliationDto extends ConciliationWaiverTokenDto {
  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(CONCILIATION_LIMITS.waiverReason)
  reason?: string | null;
}
