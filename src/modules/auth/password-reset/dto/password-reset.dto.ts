import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';
import { NormalizeEmail, Trim } from '../../../../shared/http/transforms';
import { IsColombianNit } from '../../../../shared/http/validators/is-colombian-nit.validator';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
} from '../../../../shared/security/password-policy';
import { PASSWORD_RESET_UNUSABLE_MESSAGES } from '../password-reset-rules';

const NIT_MAX_LENGTH = 30;
const EMAIL_MAX_LENGTH = 254;
const MAX_TOKEN_LENGTH = 128;

export class AdministratorPasswordResetRequestDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Ingresa el NIT del conjunto.' })
  @MaxLength(NIT_MAX_LENGTH)
  @IsColombianNit()
  nit: string;
}

export class ResidentPasswordResetRequestDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'Ingresa un correo electrónico válido.' })
  @MaxLength(EMAIL_MAX_LENGTH)
  email: string;
}

export class PasswordResetTokenDto {
  @IsString()
  @IsNotEmpty({ message: PASSWORD_RESET_UNUSABLE_MESSAGES.NOT_FOUND })
  @MaxLength(MAX_TOKEN_LENGTH)
  token: string;
}

export class ConfirmPasswordResetDto extends PasswordResetTokenDto {
  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, {
    message: PASSWORD_POLICY_MESSAGE,
  })
  password: string;
}
