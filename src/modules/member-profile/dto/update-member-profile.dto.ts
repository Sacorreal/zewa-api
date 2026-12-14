import { PhoneField } from '../../users/dto/member-profile.fields';

/**
 * Único dato que la persona edita de sí misma: nombre, documento y correo
 * los mantiene el censo (cualquier otro campo responde 400).
 */
export class UpdateMemberProfileDto {
  @PhoneField()
  phone?: string | null;
}
