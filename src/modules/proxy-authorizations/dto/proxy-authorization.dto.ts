import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { TrimToNull } from '../../../shared/http/transforms';
import { IsCalendarDate } from '../../../shared/http/validators/is-calendar-date.validator';
import {
  DocumentNumberField,
  DocumentTypeField,
  FirstNameField,
  LastNameField,
  MemberEmailField,
  PhoneField,
} from '../../users/dto/member-profile.fields';
import type { DocumentType } from '../../users/entities/membership.entity';
import {
  PROXY_AUTHORIZATION_LIMITS,
  ProxyAuthorizationScope,
} from '../entities/proxy-authorization.entity';

const SCOPE_MESSAGE =
  'Elige el alcance: representación en asambleas, trámites administrativos o general.';
const PROXY_STATUSES = ['ACTIVE', 'SCHEDULED', 'EXPIRED', 'REVOKED'] as const;

interface AttorneyChoice {
  attorneyMembershipId?: string;
}
/** Sin persona elegida del conjunto, se vincula una nueva con sus datos. */
const isNewAttorney = (dto: AttorneyChoice) => !dto.attorneyMembershipId;

export class ListProxyAuthorizationsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsUUID('all')
  propertyId?: string;

  @IsOptional()
  @IsUUID('all')
  attorneyMembershipId?: string;

  @IsOptional()
  @IsIn(PROXY_STATUSES)
  status?: (typeof PROXY_STATUSES)[number];
}

/** Llega como multipart: el documento de la autorización es el campo `file` (PDF). */
export class CreateProxyAuthorizationDto {
  /** Relación de propietario (censo) de quien otorga el poder. */
  @IsUUID('all', {
    message: 'Elige al propietario que otorga la autorización.',
  })
  ownerOccupantId: string;

  /** Persona ya vinculada al conjunto que actuará como apoderada. */
  @IsOptional()
  @IsUUID('all', { message: 'Elige a la persona apoderada.' })
  attorneyMembershipId?: string;

  @ValidateIf(isNewAttorney)
  @MemberEmailField()
  attorneyEmail?: string;

  @ValidateIf(isNewAttorney)
  @FirstNameField()
  attorneyFirstName?: string;

  @ValidateIf(isNewAttorney)
  @LastNameField()
  attorneyLastName?: string;

  @ValidateIf(isNewAttorney)
  @DocumentTypeField('attorneyDocumentType', 'attorneyDocumentNumber')
  attorneyDocumentType?: DocumentType | null;

  @ValidateIf(isNewAttorney)
  @DocumentNumberField()
  attorneyDocumentNumber?: string | null;

  @ValidateIf(isNewAttorney)
  @PhoneField()
  attorneyPhone?: string | null;

  @IsEnum(ProxyAuthorizationScope, { message: SCOPE_MESSAGE })
  scope: ProxyAuthorizationScope;

  @TrimToNull()
  @IsOptional()
  @IsString()
  @MaxLength(PROXY_AUTHORIZATION_LIMITS.scopeDetails, {
    message: `El detalle del alcance no puede superar ${PROXY_AUTHORIZATION_LIMITS.scopeDetails} caracteres.`,
  })
  scopeDetails?: string | null;

  @IsCalendarDate({
    message: 'La fecha de inicio debe tener el formato AAAA-MM-DD.',
  })
  validFrom: string;

  @IsCalendarDate({
    message: 'La fecha de vencimiento debe tener el formato AAAA-MM-DD.',
  })
  validUntil: string;
}

/** CA-09: ¿la persona puede actuar por el propietario de ese inmueble con ese alcance? */
export class VerifyProxyAuthorizationDto {
  @IsUUID('all', { message: 'Elige a la persona apoderada.' })
  attorneyMembershipId: string;

  @IsUUID('all', { message: 'Elige la unidad.' })
  propertyId: string;

  @IsEnum(ProxyAuthorizationScope, { message: SCOPE_MESSAGE })
  scope: ProxyAuthorizationScope;

  /** Fecha de la operación; por defecto, hoy en Colombia. */
  @IsOptional()
  @IsCalendarDate()
  on?: string;
}
