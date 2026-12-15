import { applyDecorators } from '@nestjs/common';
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
import { PastCalendarDateField } from '../../../shared/http/validators/past-calendar-date.field';
import {
  NormalizeEmail,
  Trim,
  TrimToNull,
} from '../../../shared/http/transforms';
import {
  DocumentType,
  MEMBER_PROFILE_LIMITS,
} from '../entities/membership.entity';

const EMAIL_MAX_LENGTH = 254;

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

/**
 * Validación de los datos personales de una persona del conjunto. La
 * comparten el censo y «Roles y responsabilidades» (mismos mensajes).
 */
export const MemberEmailField = () =>
  applyDecorators(
    NormalizeEmail(),
    IsEmail({}, { message: 'Ingresa un correo electrónico válido.' }),
    MaxLength(EMAIL_MAX_LENGTH),
  );

export const FirstNameField = () =>
  applyDecorators(
    Trim(),
    IsString({ message: 'Los nombres son obligatorios.' }),
    IsNotEmpty({ message: 'Los nombres son obligatorios.' }),
    MaxLength(MEMBER_PROFILE_LIMITS.firstName, {
      message: `Los nombres no pueden superar ${MEMBER_PROFILE_LIMITS.firstName} caracteres.`,
    }),
  );

export const LastNameField = () =>
  applyDecorators(
    Trim(),
    IsString({ message: 'Los apellidos son obligatorios.' }),
    IsNotEmpty({ message: 'Los apellidos son obligatorios.' }),
    MaxLength(MEMBER_PROFILE_LIMITS.lastName, {
      message: `Los apellidos no pueden superar ${MEMBER_PROFILE_LIMITS.lastName} caracteres.`,
    }),
  );

/**
 * Obligatorio si se informa el número de documento (`numberField`, el
 * campo hermano con el número).
 */
export const DocumentTypeField = (
  typeField = 'documentType',
  numberField = 'documentNumber',
) =>
  applyDecorators(
    Transform(toUpperOrNull),
    ValidateIf(
      (dto: Record<string, unknown>) =>
        dto[typeField] != null || dto[numberField] != null,
    ),
    IsEnum(DocumentType, {
      message: 'Indica el tipo de documento: CC, CE, TI, PA, PPT o NIT.',
    }),
  );

export const DocumentNumberField = () =>
  applyDecorators(
    Transform(normalizeDocumentNumber),
    IsOptional(),
    Matches(/^[A-Z0-9-]{3,30}$/, {
      message:
        'El número de documento solo admite letras, números y guiones (3 a 30 caracteres).',
    }),
  );

export const PhoneField = () =>
  applyDecorators(
    TrimToNull(),
    IsOptional(),
    Matches(/^[0-9+()\s-]{7,30}$/, {
      message: 'Ingresa un teléfono válido (7 a 30 dígitos).',
    }),
  );

export const BirthDateField = () =>
  PastCalendarDateField('La fecha de nacimiento');
