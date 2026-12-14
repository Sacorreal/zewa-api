import { IsNotEmpty, IsString, Length, MaxLength } from 'class-validator';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
} from '../../../shared/security/password-policy';

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty({ message: 'Ingresa tu contraseña actual.' })
  @MaxLength(PASSWORD_MAX_LENGTH)
  currentPassword: string;

  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, {
    message: PASSWORD_POLICY_MESSAGE,
  })
  newPassword: string;
}
