import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  NormalizeEmail,
  Trim,
  TrimToNull,
} from '../../../shared/http/transforms';
import { IsCalendarDate } from '../../../shared/http/validators/is-calendar-date.validator';
import { ReserveAttachmentDto } from '../../sanction-cases/dto/sanction-case.dto';
import { CLOCK_TIME_PATTERN, IncidentTimeKind } from '../incident-time';
import {
  OffenderCapacity,
  PSC_INCIDENT_LIMITS,
  PscEvidenceKind,
  ReportSource,
} from '../psc-incident';

const TIME_MESSAGE = 'La hora debe tener el formato HH:MM.';

/** Datos del hecho (paso 5.1); la coherencia entre campos la valida `pscIncidentError`. */
export class PscIncidentDto {
  @IsCalendarDate()
  occurredOn: string;

  @IsEnum(IncidentTimeKind, { message: 'Indica cómo se conoce la hora.' })
  timeKind: IncidentTimeKind;

  @IsOptional()
  @TrimToNull()
  @Matches(CLOCK_TIME_PATTERN, { message: TIME_MESSAGE })
  timeFrom?: string | null;

  @IsOptional()
  @TrimToNull()
  @Matches(CLOCK_TIME_PATTERN, { message: TIME_MESSAGE })
  timeTo?: string | null;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Indica el lugar del hecho.' })
  @MaxLength(PSC_INCIDENT_LIMITS.place)
  place: string;

  @IsEnum(ReportSource, { message: 'Indica quién reporta el hecho.' })
  reportSource: ReportSource;

  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(PSC_INCIDENT_LIMITS.reportSourceOther)
  reportSourceOther?: string | null;

  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(PSC_INCIDENT_LIMITS.reporterName)
  reporterName?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'La unidad de quien reporta no es válida.' })
  reporterPropertyId?: string | null;

  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(PSC_INCIDENT_LIMITS.reporterContact)
  reporterContact?: string | null;

  @IsEnum(OffenderCapacity, {
    message: 'Indica la calidad del presunto infractor.',
  })
  offenderCapacity: OffenderCapacity;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Describe el hecho.' })
  @MaxLength(PSC_INCIDENT_LIMITS.description)
  description: string;

  @IsOptional()
  @IsUUID('all', { message: 'La parte afectada no es válida.' })
  affectedPartyMembershipId?: string | null;

  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(PSC_INCIDENT_LIMITS.affectedPartyName)
  affectedPartyName?: string | null;

  @IsOptional()
  @NormalizeEmail()
  @IsEmail({}, { message: 'Ingresa un correo electrónico válido.' })
  @MaxLength(PSC_INCIDENT_LIMITS.affectedPartyEmail)
  affectedPartyEmail?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'El expediente anterior no es válido.' })
  previousProcessId?: string | null;

  @IsOptional()
  @IsUUID('all', { message: 'El acuerdo incumplido no es válido.' })
  breachedAgreementProcessId?: string | null;
}

export class RegisterPscCaseDto extends PscIncidentDto {
  @IsUUID('all', { message: 'Elige la unidad.' })
  propertyId: string;
}

/** Anulación por el administrador o descarte por el Consejo ([MOTIVO ANULACION]). */
export class VoidPscCaseDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Escribe el motivo de la anulación.' })
  @MaxLength(PSC_INCIDENT_LIMITS.voidReason)
  reason: string;
}

export class PscEvidenceDetailsDto {
  @IsEnum(PscEvidenceKind, { message: 'Indica el tipo de prueba.' })
  kind: PscEvidenceKind;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Describe la prueba.' })
  @MaxLength(PSC_INCIDENT_LIMITS.evidenceDescription)
  description: string;
}

export class ReservePscEvidenceDto extends ReserveAttachmentDto {
  @IsEnum(PscEvidenceKind, { message: 'Indica el tipo de prueba.' })
  kind: PscEvidenceKind;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Describe la prueba.' })
  @MaxLength(PSC_INCIDENT_LIMITS.evidenceDescription)
  description: string;
}
