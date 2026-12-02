import { IsEmail, IsOptional, MaxLength } from 'class-validator';
import { TrimToNull } from '../../../shared/http/transforms';
import { COUNCIL_MEMBER_LIMITS } from '../entities/council-member.entity';

export class UpdateCouncilSettingsDto {
  /** Correo colectivo del consejo; vacío o `null` lo quita. */
  @TrimToNull()
  @IsOptional()
  @IsEmail({}, { message: 'Ingresa un correo electrónico válido.' })
  @MaxLength(COUNCIL_MEMBER_LIMITS.email)
  notificationEmail: string | null;
}
