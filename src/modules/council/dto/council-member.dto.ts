import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ToBoolean } from '../../../shared/http/transforms';
import { IsCalendarDate } from '../../../shared/http/validators/is-calendar-date.validator';
import { ACCEPTANCE_UNUSABLE_MESSAGES } from '../council-member-rules';
import { CouncilRole } from '../entities/council-member.entity';

const MAX_TOKEN_LENGTH = 128;
const ROLE_MESSAGE =
  'Elige el rol en el consejo: presidente, secretario o miembro.';

export class AppointCouncilMemberDto {
  /** Relación de propietario (censo) de la persona elegida. */
  @IsUUID('all', { message: 'Elige al propietario.' })
  occupantId: string;

  @IsEnum(CouncilRole, { message: ROLE_MESSAGE })
  role: CouncilRole;

  /** Último día del periodo (AAAA-MM-DD); sin él, el nombramiento no tiene término. */
  @IsOptional()
  @IsCalendarDate({
    message: 'La fecha de fin del periodo debe tener el formato AAAA-MM-DD.',
  })
  termEndsOn?: string;
}

export class ChangeCouncilRoleDto {
  @IsEnum(CouncilRole, { message: ROLE_MESSAGE })
  role: CouncilRole;
}

export class ListCouncilQueryDto {
  /** `true`: incluye los nombramientos rechazados y retirados. */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  history?: boolean;
}

export class CouncilCandidatesQueryDto {
  @IsUUID('all', { message: 'Elige la unidad.' })
  propertyId: string;
}

export class CouncilAcceptanceTokenDto {
  @IsString()
  @IsNotEmpty({ message: ACCEPTANCE_UNUSABLE_MESSAGES.NOT_FOUND })
  @MaxLength(MAX_TOKEN_LENGTH)
  token: string;
}
