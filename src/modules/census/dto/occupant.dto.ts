import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import {
  NormalizeEmail,
  Trim,
  TrimToNull,
} from '../../../shared/http/transforms';
import { PropertyCode } from '../../properties/dto/property.dto';
import {
  ToOccupancy,
  ToRelation,
} from '../../properties/dto/property-transforms';
import {
  OccupantStatus,
  PropertyRelation,
} from '../../properties/entities/property-occupant.entity';
import { PropertyOccupancy } from '../../properties/entities/property.entity';
import {
  DocumentType,
  MEMBER_PROFILE_LIMITS,
} from '../../users/entities/membership.entity';

const EMAIL_MAX_LENGTH = 254;
const SEARCH_MAX_LENGTH = 100;

/** `1.023.456 789` → `1023456789`; vacío → `null`. */
const normalizeDocumentNumber = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace(/[.\s]/g, '').toUpperCase();
  return cleaned === '' ? null : cleaned;
};

const toUpperOrNull = ({ value }: { value: unknown }): unknown => {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim().toUpperCase();
  return trimmed === '' ? null : trimmed;
};

/** Datos personales que el conjunto registra de cada persona del censo. */
export class MemberProfileDto {
  @Trim()
  @IsString({ message: 'Los nombres son obligatorios.' })
  @IsNotEmpty({ message: 'Los nombres son obligatorios.' })
  @MaxLength(MEMBER_PROFILE_LIMITS.firstName, {
    message: `Los nombres no pueden superar ${MEMBER_PROFILE_LIMITS.firstName} caracteres.`,
  })
  firstName: string;

  @Trim()
  @IsString({ message: 'Los apellidos son obligatorios.' })
  @IsNotEmpty({ message: 'Los apellidos son obligatorios.' })
  @MaxLength(MEMBER_PROFILE_LIMITS.lastName, {
    message: `Los apellidos no pueden superar ${MEMBER_PROFILE_LIMITS.lastName} caracteres.`,
  })
  lastName: string;

  /** Obligatorio si se informa el número de documento. */
  @Transform(toUpperOrNull)
  @ValidateIf(
    (dto: MemberProfileDto) =>
      dto.documentType != null || dto.documentNumber != null,
  )
  @IsEnum(DocumentType, {
    message: 'Indica el tipo de documento: CC, CE, TI, PA, PPT o NIT.',
  })
  documentType?: DocumentType | null;

  @Transform(normalizeDocumentNumber)
  @IsOptional()
  @Matches(/^[A-Z0-9-]{3,30}$/, {
    message:
      'El número de documento solo admite letras, números y guiones (3 a 30 caracteres).',
  })
  documentNumber?: string | null;

  @TrimToNull()
  @IsOptional()
  @Matches(/^[0-9+()\s-]{7,30}$/, {
    message: 'Ingresa un teléfono válido (7 a 30 dígitos).',
  })
  phone?: string | null;
}

export class RegisterOccupantDto extends MemberProfileDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'Ingresa un correo electrónico válido.' })
  @MaxLength(EMAIL_MAX_LENGTH)
  email: string;

  @ToRelation()
  @IsEnum(PropertyRelation, {
    message: 'La relación debe ser propietario o arrendatario.',
  })
  relation: PropertyRelation;
}

export class UpdateOccupantDto extends MemberProfileDto {}

/** Fila del CSV del censo: la persona, su inmueble y, opcionalmente, la ocupación. */
export class CensusRowDto extends RegisterOccupantDto {
  /** Opcional aquí: `UnitLocationCsv` la exige según el esquema del conjunto. */
  @IsOptional()
  @PropertyCode('section')
  section: string | null;

  @PropertyCode('unit')
  unit: string;

  @IsOptional()
  @ToOccupancy()
  @IsEnum(PropertyOccupancy, {
    message: 'La ocupación debe ser propietario, arrendatario o desocupado.',
  })
  occupancy?: PropertyOccupancy;
}

export class ListCensusQueryDto extends PaginationQueryDto {
  /** Coincide con nombre, apellido, correo, documento o «agrupación unidad». */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsEnum(PropertyRelation)
  relation?: PropertyRelation;

  @IsOptional()
  @IsEnum(OccupantStatus)
  status?: OccupantStatus;
}
