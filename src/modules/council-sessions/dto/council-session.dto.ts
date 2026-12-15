import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DeclaredFileDto } from '../../../shared/http/declared-file.dto';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim, TrimToNull } from '../../../shared/http/transforms';
import {
  ConvocationModality,
  CONVOCATION_LIMITS,
} from '../entities/council-session-convocation.entity';
import { INVITEE_LIMITS } from '../entities/council-session-invitee.entity';
import {
  SessionRole,
  SIGNER_LIMITS,
} from '../entities/council-session-signer.entity';
import {
  CouncilSessionKind,
  CouncilSessionStatus,
} from '../entities/council-session.entity';

const SEARCH_MAX_LENGTH = 50;

/** Respuestas que el miembro puede dar (pendiente es el estado inicial). */
export const ATTENDANCE_ANSWERS = ['ACCEPTED', 'DECLINED'] as const;
export type AttendanceAnswer = (typeof ATTENDANCE_ANSWERS)[number];

/** Las reglas cruzadas (lugar o enlace según la modalidad) viven en `convocationError`. */
export class ConvocationDto {
  @IsIn(Object.values(ConvocationModality), {
    message: 'La modalidad debe ser presencial o virtual.',
  })
  modality: ConvocationModality;

  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(CONVOCATION_LIMITS.location, {
    message: `El lugar no puede superar ${CONVOCATION_LIMITS.location} caracteres.`,
  })
  location?: string | null;

  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(CONVOCATION_LIMITS.meetingUrl, {
    message: 'El enlace de la reunión es demasiado largo.',
  })
  meetingUrl?: string | null;

  @Trim()
  @IsString({ message: 'Indica el objeto de la sesión.' })
  @MaxLength(CONVOCATION_LIMITS.purpose, {
    message: `El objeto de la sesión no puede superar ${CONVOCATION_LIMITS.purpose} caracteres.`,
  })
  purpose: string;
}

export class CreateCouncilSessionDto {
  /** Fecha y hora con zona (ISO 8601), p. ej. `2026-12-20T18:00:00-05:00`. */
  @IsISO8601(
    { strict: true },
    { message: 'Indica la fecha y hora de la sesión.' },
  )
  heldAt: string;

  @IsIn(Object.values(CouncilSessionKind), {
    message: 'El tipo de sesión debe ser ordinaria o extraordinaria.',
  })
  kind: CouncilSessionKind;

  @IsBoolean({ message: 'Indica si se envía la convocatoria.' })
  convene: boolean;

  @IsOptional()
  @ValidateNested()
  @Type(() => ConvocationDto)
  convocation?: ConvocationDto;
}

export class ListCouncilSessionsQueryDto extends PaginationQueryDto {
  /** Coincide con el código del acta (`ACTA-CA-2026-007`). */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  /** Año de la sesión en Colombia. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year?: number;

  @IsOptional()
  @IsIn(Object.values(CouncilSessionStatus))
  status?: CouncilSessionStatus;
}

export class AttendanceAnswerDto {
  @IsIn(ATTENDANCE_ANSWERS, {
    message: 'Indica si asistirás o no a la sesión.',
  })
  response: AttendanceAnswer;

  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(INVITEE_LIMITS.comment, {
    message: `El comentario no puede superar ${INVITEE_LIMITS.comment} caracteres.`,
  })
  comment?: string | null;
}

const MAX_TOKEN_LENGTH = 128;
const INVALID_LINK = 'El enlace de la convocatoria no es válido.';

export class SessionInvitationTokenDto {
  @IsString({ message: INVALID_LINK })
  @IsNotEmpty({ message: INVALID_LINK })
  @MaxLength(MAX_TOKEN_LENGTH, { message: INVALID_LINK })
  token: string;
}

export class AnswerSessionInvitationDto extends AttendanceAnswerDto {
  @IsString({ message: INVALID_LINK })
  @IsNotEmpty({ message: INVALID_LINK })
  @MaxLength(MAX_TOKEN_LENGTH, { message: INVALID_LINK })
  token: string;
}

/** PDF del acta que el navegador subirá directo al storage. */
export class RequestMinutesUploadDto extends DeclaredFileDto {}

/** Respuestas que un firmante puede dar al acta. */
export const SIGNATURE_ANSWERS = ['SIGNED', 'NOT_SIGNED'] as const;
export type SignatureAnswer = (typeof SIGNATURE_ANSWERS)[number];

/** Tope de firmantes de una ronda (el consejo nunca es tan grande). */
const MAX_SIGNERS = 50;

export class SignerChoiceDto {
  @IsUUID('4', { message: 'Elige un miembro del consejo válido.' })
  councilMemberId: string;

  @IsIn(Object.values(SessionRole), {
    message: 'El rol en la sesión debe ser Presidente, Secretario o Consejero.',
  })
  sessionRole: SessionRole;
}

/** Las reglas cruzadas (un Presidente, un Secretario, sin repetidos) viven en `signersError`. */
export class SignatureRequestDto {
  @IsArray({ message: 'Indica los firmantes del acta.' })
  @ArrayMinSize(2, {
    message:
      'Selecciona al menos dos firmantes: el Presidente y el Secretario de la sesión.',
  })
  @ArrayMaxSize(MAX_SIGNERS)
  @ValidateNested({ each: true })
  @Type(() => SignerChoiceDto)
  signers: SignerChoiceDto[];
}

export class SignatureAnswerDto {
  @IsIn(SIGNATURE_ANSWERS, { message: 'Indica si firmas o no el acta.' })
  answer: SignatureAnswer;

  @IsOptional()
  @TrimToNull()
  @IsString()
  @MaxLength(SIGNER_LIMITS.comment, {
    message: `El comentario no puede superar ${SIGNER_LIMITS.comment} caracteres.`,
  })
  comment?: string | null;
}

const INVALID_SIGNATURE_LINK = 'El enlace para firmar el acta no es válido.';

export class SignatureTokenDto {
  @IsString({ message: INVALID_SIGNATURE_LINK })
  @IsNotEmpty({ message: INVALID_SIGNATURE_LINK })
  @MaxLength(MAX_TOKEN_LENGTH, { message: INVALID_SIGNATURE_LINK })
  token: string;
}

export class AnswerMinutesSignatureDto extends SignatureAnswerDto {
  @IsString({ message: INVALID_SIGNATURE_LINK })
  @IsNotEmpty({ message: INVALID_SIGNATURE_LINK })
  @MaxLength(MAX_TOKEN_LENGTH, { message: INVALID_SIGNATURE_LINK })
  token: string;
}
