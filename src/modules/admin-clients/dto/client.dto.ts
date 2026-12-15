import { applyDecorators } from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  NormalizeEmail,
  ToBoolean,
  ToTrimmedArray,
  Trim,
  TrimToNull,
  TrimUpper,
} from '../../../shared/http/transforms';
import { UnitLocationLabel } from '../../tenants/unit-location-scheme';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { IsColombianNit } from '../../../shared/http/validators/is-colombian-nit.validator';
import { CONTEXT_DOCUMENT_LIMITS } from '../../context-documents/context-document';
import {
  TENANT_PROFILE_LIMITS,
  TenantStatus,
} from '../../tenants/entities/tenant.entity';
import { MAX_DOCUMENTS_PER_UPLOAD } from '../../context-documents/document-file';
import {
  TENANT_CODE_MESSAGE,
  TENANT_CODE_PATTERN,
} from '../../../utils/tenant-code';
import { ParkingsPerUnitField } from '../../tenants/parkings-per-unit';

export const CLIENT_NAME_MAX_LENGTH = TENANT_PROFILE_LIMITS.name;
const TAX_ID_MAX_LENGTH = 30;
const EMAIL_MAX_LENGTH = 254;

/** Sigla del conjunto (NDP), normalizada a mayúsculas. */
const TenantCodeField = () =>
  applyDecorators(
    TrimUpper(),
    IsString(),
    IsNotEmpty({ message: 'La sigla del conjunto es obligatoria.' }),
    Matches(TENANT_CODE_PATTERN, { message: TENANT_CODE_MESSAGE }),
  );

/**
 * Esquema de ubicación de las unidades. En multipart, `unitSectionLabel`
 * vacío significa «sin agrupación» (un solo nivel) y omitirlo, no cambiarlo
 * (o Torre/Apartamento al crear).
 */
export class UnitLocationSchemeDto {
  @IsOptional()
  @TrimToNull()
  @UnitLocationLabel('agrupación')
  unitSectionLabel?: string | null;

  @IsOptional()
  @UnitLocationLabel('unidad')
  unitLabel?: string;
}

/** Esquema de ubicación y parqueaderos por unidad: definen el CSV de la estructura. */
export class StructureLayoutDto extends UnitLocationSchemeDto {
  /** Máximo de parqueaderos por unidad (0 a 10); omitirlo no lo cambia (o 1 al crear). */
  @IsOptional()
  @ParkingsPerUnitField()
  parkingsPerUnit?: number;
}

export class CreateClientDto extends StructureLayoutDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre del conjunto es obligatorio.' })
  @MaxLength(CLIENT_NAME_MAX_LENGTH, {
    message: `El nombre no puede superar ${CLIENT_NAME_MAX_LENGTH} caracteres.`,
  })
  name: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El NIT es obligatorio.' })
  @MaxLength(TAX_ID_MAX_LENGTH)
  @IsColombianNit()
  taxId: string;

  /** Opcional en el API (obligatoria en la UI): sin ella no se crean procesos sancionatorios. */
  @IsOptional()
  @TenantCodeField()
  code?: string;

  @NormalizeEmail()
  @IsEmail({}, { message: 'Ingresa un correo electrónico válido.' })
  @MaxLength(EMAIL_MAX_LENGTH)
  administratorEmail: string;

  /** Nombre de cada archivo del campo `documents`, en el mismo orden. */
  @IsOptional()
  @ToTrimmedArray()
  @IsArray()
  @ArrayMaxSize(MAX_DOCUMENTS_PER_UPLOAD, {
    message: `Puedes cargar hasta ${MAX_DOCUMENTS_PER_UPLOAD} documentos a la vez.`,
  })
  @IsString({ each: true })
  @IsNotEmpty({ each: true, message: 'Indica el nombre de cada documento.' })
  @MaxLength(CONTEXT_DOCUMENT_LIMITS.name, {
    each: true,
    message: `El nombre del documento no puede superar ${CONTEXT_DOCUMENT_LIMITS.name} caracteres.`,
  })
  documentNames?: string[];
}

export class UpdateClientDto extends StructureLayoutDto {
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre del conjunto es obligatorio.' })
  @MaxLength(CLIENT_NAME_MAX_LENGTH, {
    message: `El nombre no puede superar ${CLIENT_NAME_MAX_LENGTH} caracteres.`,
  })
  name?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El NIT es obligatorio.' })
  @MaxLength(TAX_ID_MAX_LENGTH)
  @IsColombianNit()
  taxId?: string;

  @IsOptional()
  @TenantCodeField()
  code?: string;

  /** Quita el logo actual (se usará la imagen institucional de ZEWA). */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  removeLogo?: boolean;
}

export const CHANGEABLE_STATUSES = [
  TenantStatus.Active,
  TenantStatus.Suspended,
] as const;

export class ChangeClientStatusDto {
  @IsIn(CHANGEABLE_STATUSES, {
    message: 'El estado debe ser ACTIVE (reactivar) o SUSPENDED (suspender).',
  })
  status: (typeof CHANGEABLE_STATUSES)[number];
}

export const CLIENT_SORTS = ['createdAt:desc', 'createdAt:asc'] as const;
export type ClientSort = (typeof CLIENT_SORTS)[number];

export class ListClientsQueryDto extends PaginationQueryDto {
  /** Coincide con el nombre, la sigla o los dígitos del NIT. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(CLIENT_NAME_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsEnum(TenantStatus)
  status?: TenantStatus;

  @IsOptional()
  @IsIn(CLIENT_SORTS)
  sort: ClientSort = 'createdAt:desc';
}
