import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { Trim } from '../../../shared/http/transforms';
import {
  CAPABILITY_DOMAIN_PATTERN,
  CAPABILITY_KEY_PATTERN,
  CAPABILITY_LIMITS,
} from '../../authorization/capability-keys';
import { ROLE_LIMITS } from '../../authorization/entities/role.entity';

const MAX_CAPABILITIES_PER_ROLE = 500;
const KEY_MESSAGE =
  'La clave debe tener al menos dos segmentos en minúscula separados por punto (p. ej. «finanzas.reportes.view»).';
const DOMAIN_MESSAGE =
  'El dominio debe ser una palabra en minúscula (letras, números o guiones).';

export class UpdateRoleDto {
  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre del rol no puede quedar vacío.' })
  @MaxLength(ROLE_LIMITS.name)
  name?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(ROLE_LIMITS.description)
  description?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

/** Reemplaza el conjunto completo de capacidades del rol. */
export class SetRoleCapabilitiesDto {
  @IsArray()
  @ArrayMaxSize(MAX_CAPABILITIES_PER_ROLE)
  @IsUUID('all', { each: true, message: 'Capacidad desconocida.' })
  capabilityIds: string[];
}

export class CapabilityQueryDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(CAPABILITY_LIMITS.key)
  search?: string;

  @IsOptional()
  @Matches(CAPABILITY_DOMAIN_PATTERN)
  domain?: string;
}

export class CreateCapabilityDto {
  @Trim()
  @MaxLength(CAPABILITY_LIMITS.key)
  @Matches(CAPABILITY_KEY_PATTERN, { message: KEY_MESSAGE })
  key: string;

  @Trim()
  @MaxLength(CAPABILITY_LIMITS.domain)
  @Matches(CAPABILITY_DOMAIN_PATTERN, { message: DOMAIN_MESSAGE })
  domain: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Indica el nombre de la capacidad.' })
  @MaxLength(CAPABILITY_LIMITS.name)
  name: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(CAPABILITY_LIMITS.description)
  description?: string;
}

/** La clave de una capacidad de sistema no se edita (409). */
export class UpdateCapabilityDto {
  @IsOptional()
  @Trim()
  @MaxLength(CAPABILITY_LIMITS.key)
  @Matches(CAPABILITY_KEY_PATTERN, { message: KEY_MESSAGE })
  key?: string;

  @IsOptional()
  @Trim()
  @MaxLength(CAPABILITY_LIMITS.domain)
  @Matches(CAPABILITY_DOMAIN_PATTERN, { message: DOMAIN_MESSAGE })
  domain?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'El nombre de la capacidad no puede quedar vacío.' })
  @MaxLength(CAPABILITY_LIMITS.name)
  name?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(CAPABILITY_LIMITS.description)
  description?: string;
}
