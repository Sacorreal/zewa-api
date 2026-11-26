import {
  IsBoolean,
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { ToBoolean, Trim, TrimToNull } from '../../../shared/http/transforms';
import { TENANT_PROFILE_LIMITS as LIMITS } from '../../tenants/entities/tenant.entity';

/** Datos básicos que el administrador edita; el NIT solo lo cambia el SUPERADMIN. */
export class UpdateTenantProfileDto {
  @Trim()
  @IsString({ message: 'El nombre del conjunto es obligatorio.' })
  @IsNotEmpty({ message: 'El nombre del conjunto es obligatorio.' })
  @MaxLength(LIMITS.name, {
    message: `El nombre no puede superar ${LIMITS.name} caracteres.`,
  })
  name: string;

  @TrimToNull()
  @IsOptional()
  @MaxLength(LIMITS.address, {
    message: `La dirección no puede superar ${LIMITS.address} caracteres.`,
  })
  address?: string | null;

  @TrimToNull()
  @IsOptional()
  @MaxLength(LIMITS.city, {
    message: `La ciudad no puede superar ${LIMITS.city} caracteres.`,
  })
  city?: string | null;

  @TrimToNull()
  @IsOptional()
  @Matches(/^[0-9+()\s-]{7,30}$/, {
    message: 'Ingresa un teléfono válido (7 a 30 dígitos).',
  })
  phone?: string | null;

  @TrimToNull()
  @IsOptional()
  @IsEmail({}, { message: 'Ingresa un correo electrónico válido.' })
  @MaxLength(LIMITS.contactEmail)
  contactEmail?: string | null;

  /** Quita el logo actual (se usará la imagen institucional de ZEWA). */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  removeLogo?: boolean;
}
