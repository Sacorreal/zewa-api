import {
  IsEmail,
  IsNotEmpty,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PASSWORD_MAX_LENGTH } from '../../../shared/security/password-policy';
import { NormalizeEmail, Trim } from '../../../shared/http/transforms';
import { IsColombianNit } from '../../../shared/http/validators/is-colombian-nit.validator';

const NIT_MAX_LENGTH = 30;

abstract class PasswordCredentialsDto {
  @IsString()
  @IsNotEmpty({ message: 'Ingresa tu contraseña.' })
  @MaxLength(PASSWORD_MAX_LENGTH)
  password: string;
}

export class LoginDto extends PasswordCredentialsDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'Ingresa un correo electrónico válido.' })
  @MaxLength(254)
  email: string;
}

/** Acceso de residentes y propietarios: mismo contrato que el login por correo. */
export class ResidentLoginDto extends LoginDto {}

/** Acceso del administrador del conjunto con el NIT del conjunto. */
export class AdministratorLoginDto extends PasswordCredentialsDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Ingresa el NIT del conjunto.' })
  @MaxLength(NIT_MAX_LENGTH)
  @IsColombianNit()
  nit: string;
}

export class RefreshDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  refreshToken: string;
}

export class SelectTenantDto {
  @IsUUID('4', { message: 'El conjunto seleccionado no es válido.' })
  tenantId: string;
}
