import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { ReasonDto } from '../../../shared/http/reason.dto';
import { Trim, TrimToNull } from '../../../shared/http/transforms';
import { IsCalendarDate } from '../../../shared/http/validators/is-calendar-date.validator';
import {
  MANUAL_ROLES,
  requiresContract,
} from '../../authorization/role-catalog';
import {
  DocumentNumberField,
  DocumentTypeField,
  FirstNameField,
  LastNameField,
  MemberEmailField,
  PhoneField,
} from '../../users/dto/member-profile.fields';
import {
  MembershipRoleName,
  ROLE_ASSIGNMENT_LIMITS,
} from '../../users/entities/membership-role.entity';
import {
  type DocumentType,
  MembershipStatus,
} from '../../users/entities/membership.entity';
import {
  CounterpartyType,
  ROLE_CONTRACT_LIMITS,
} from '../entities/role-assignment-contract.entity';

const SEARCH_MAX_LENGTH = 100;
const ROLE_MESSAGE =
  'Elige un rol que se asigne desde el conjunto: contador, revisor fiscal, proveedor, operador o comité de convivencia.';

/** `?roles=A,B` o `?roles=A&roles=B` → `['A', 'B']`. */
const toList = ({ value }: { value: unknown }): unknown => {
  if (value === undefined || value === null || value === '') return undefined;
  const values: unknown[] = Array.isArray(value) ? value : [value];
  return values
    .flatMap((item) => (typeof item === 'string' ? item.split(',') : [item]))
    .map((item) => (typeof item === 'string' ? item.trim() : item))
    .filter((item) => item !== '');
};

export enum RoleMatch {
  Any = 'any',
  All = 'all',
}

/** RF-10: personas del conjunto filtradas por uno o varios roles vigentes. */
export class ListMembersQueryDto extends PaginationQueryDto {
  /** Coincide con nombre, apellido, correo o documento. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @Transform(toList)
  @ArrayMaxSize(Object.values(MembershipRoleName).length)
  @IsEnum(MembershipRoleName, { each: true, message: 'Rol desconocido.' })
  roles?: MembershipRoleName[];

  /** `all`: la persona debe tener todos los roles indicados a la vez. */
  @IsOptional()
  @IsEnum(RoleMatch)
  match?: RoleMatch;

  /** Sin estado, se excluyen las vinculaciones finalizadas. */
  @IsOptional()
  @IsEnum(MembershipStatus)
  status?: MembershipStatus;
}

interface ContractFields {
  role?: MembershipRoleName;
}

const needsContract = (dto: ContractFields) =>
  dto.role !== undefined && requiresContract(dto.role);

/**
 * Datos de vigencia y, si el rol lo exige, del contrato. Llega como
 * multipart (el documento del contrato es el campo `file`, opcional).
 */
export class RoleTermsDto {
  @IsOptional()
  @IsCalendarDate({
    message: 'La fecha de inicio debe tener el formato AAAA-MM-DD.',
  })
  startsOn?: string;

  @TrimToNull()
  @IsOptional()
  @IsCalendarDate({
    message: 'La fecha de fin debe tener el formato AAAA-MM-DD.',
  })
  endsOn?: string | null;

  @TrimToNull()
  @IsOptional()
  @IsString()
  @MaxLength(ROLE_ASSIGNMENT_LIMITS.notes, {
    message: `Las notas no pueden superar ${ROLE_ASSIGNMENT_LIMITS.notes} caracteres.`,
  })
  notes?: string | null;

  @ValidateIf(needsContract)
  @IsEnum(CounterpartyType, {
    message: 'Indica si el contrato es con una persona o con una empresa.',
  })
  counterpartyType?: CounterpartyType;

  @ValidateIf(needsContract)
  @Trim()
  @IsString({ message: 'Indica con quién es el contrato.' })
  @IsNotEmpty({ message: 'Indica con quién es el contrato.' })
  @MaxLength(ROLE_CONTRACT_LIMITS.counterpartyName)
  counterpartyName?: string;

  @TrimToNull()
  @IsOptional()
  @IsString()
  @MaxLength(ROLE_CONTRACT_LIMITS.counterpartyTaxId)
  counterpartyTaxId?: string | null;

  @ValidateIf(needsContract)
  @Trim()
  @IsString({ message: 'Describe el servicio u objeto del contrato.' })
  @IsNotEmpty({ message: 'Describe el servicio u objeto del contrato.' })
  @MaxLength(ROLE_CONTRACT_LIMITS.subject)
  contractSubject?: string;

  @TrimToNull()
  @IsOptional()
  @IsString()
  @MaxLength(ROLE_CONTRACT_LIMITS.contractReference)
  contractReference?: string | null;
}

export class AssignRoleDto extends RoleTermsDto {
  @IsIn(MANUAL_ROLES, { message: ROLE_MESSAGE })
  role: MembershipRoleName;
}

/** Vincula a una persona al conjunto con su primer rol (identidad única por correo). */
export class LinkMemberDto extends AssignRoleDto {
  @MemberEmailField()
  email: string;

  @FirstNameField()
  firstName: string;

  @LastNameField()
  lastName: string;

  @DocumentTypeField()
  documentType?: DocumentType | null;

  @DocumentNumberField()
  documentNumber?: string | null;

  @PhoneField()
  phone?: string | null;
}

/** Edición de una asignación manual vigente: no cambia el rol ni su inicio. */
export class UpdateRoleAssignmentDto extends RoleTermsDto {}

export const MEMBERSHIP_STATUS_TARGETS = [
  MembershipStatus.Active,
  MembershipStatus.Suspended,
  MembershipStatus.Revoked,
] as const;

export class ChangeMembershipStatusDto extends ReasonDto {
  @IsIn(MEMBERSHIP_STATUS_TARGETS, {
    message: 'El estado debe ser activa, suspendida o finalizada.',
  })
  status: (typeof MEMBERSHIP_STATUS_TARGETS)[number];
}
