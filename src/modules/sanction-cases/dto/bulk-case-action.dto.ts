import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { IsCalendarDate } from '../../../shared/http/validators/is-calendar-date.validator';
import { Trim } from '../../../shared/http/transforms';
import { COUNCIL_MINUTES_MAX_LENGTH } from '../../defense-analysis/entities/defense-decision.entity';

/** Acciones que admiten el cambio masivo. */
export enum BulkCaseAction {
  NoDefenseResolution = 'NO_DEFENSE_RESOLUTION',
  JudicialNotFiled = 'JUDICIAL_NOT_FILED',
  AccountingCharged = 'ACCOUNTING_CHARGED',
  PaymentPending = 'PAYMENT_PENDING',
}

export const BULK_MAX_PROCESSES = 200;

const needsSession = (dto: BulkCaseActionDto) =>
  dto.action === BulkCaseAction.NoDefenseResolution;

export class BulkCaseActionDto {
  @IsIn(Object.values(BulkCaseAction))
  action: BulkCaseAction;

  @IsArray()
  @ArrayNotEmpty({ message: 'Elige al menos un expediente.' })
  @ArrayMaxSize(BULK_MAX_PROCESSES)
  @IsUUID('all', { each: true })
  processIds: string[];

  /** Acta común de la sesión del Consejo (resolución sin descargos). */
  @ValidateIf(needsSession)
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Escribe el número del acta del Consejo.' })
  @MaxLength(COUNCIL_MINUTES_MAX_LENGTH)
  minutesNumber?: string;

  @ValidateIf(needsSession)
  @IsCalendarDate()
  sessionDate?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2_000)
  notes?: string;
}
