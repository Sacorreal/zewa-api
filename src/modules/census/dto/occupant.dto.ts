import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim } from '../../../shared/http/transforms';
import { PastCalendarDateField } from '../../../shared/http/validators/past-calendar-date.field';
import {
  PropertyCode,
  PropertyHouseholdDto,
} from '../../properties/dto/property.dto';
import {
  ToKinship,
  ToRelation,
} from '../../properties/dto/property-transforms';
import {
  HouseholdKinship,
  OccupantStatus,
  PropertyRelation,
} from '../../properties/entities/property-occupant.entity';
import {
  BirthDateField,
  DocumentNumberField,
  DocumentTypeField,
  FirstNameField,
  LastNameField,
  MemberEmailField,
  PhoneField,
} from '../../users/dto/member-profile.fields';
import { DocumentType } from '../../users/entities/membership.entity';

const SEARCH_MAX_LENGTH = 100;

/** Datos personales que el conjunto registra de cada persona del censo. */
export class MemberProfileDto {
  @FirstNameField()
  firstName: string;

  @LastNameField()
  lastName: string;

  @DocumentTypeField()
  documentType?: DocumentType | null;

  @DocumentNumberField()
  documentNumber?: string | null;

  /** Celular. */
  @PhoneField()
  phone?: string | null;

  /** «Teléfono 1» del formato del censo. */
  @PhoneField()
  landlinePhone?: string | null;

  /** «Teléfono 2» del formato del censo. */
  @PhoneField()
  alternatePhone?: string | null;

  @BirthDateField()
  birthDate?: string | null;
}

/**
 * Persona más los datos de su relación con el inmueble; cuáles admite cada
 * relación lo decide `relationDetailsError`.
 */
export class OccupantDetailsDto extends MemberProfileDto {
  @PastCalendarDateField('La fecha de llegada')
  arrivalOn?: string | null;

  @IsOptional()
  @ToKinship()
  @IsEnum(HouseholdKinship, {
    message:
      'El parentesco debe ser cónyuge, hijo, padre, hermano, nieto, otro familiar o no familiar.',
  })
  kinship?: HouseholdKinship | null;
}

export class RegisterOccupantDto extends OccupantDetailsDto {
  @MemberEmailField()
  email: string;

  @ToRelation()
  @IsEnum(PropertyRelation, {
    message: 'La relación debe ser propietario, arrendatario o residente.',
  })
  relation: PropertyRelation;
}

export class UpdateOccupantDto extends OccupantDetailsDto {}

/**
 * Columnas de unidad de cualquier fila del CSV del censo: su ubicación y,
 * opcionales, la ocupación y la inmobiliaria (deben coincidir entre las
 * filas de la misma unidad).
 */
export class CensusUnitRowDto extends PropertyHouseholdDto {
  /** Opcional aquí: `UnitLocationCsv` la exige según el esquema del conjunto. */
  @IsOptional()
  @PropertyCode('section')
  section: string | null;

  @PropertyCode('unit')
  unit: string;
}

export class ListCensusQueryDto extends PaginationQueryDto {
  /** Coincide con nombre, apellido, correo, documento o «agrupación unidad». */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  search?: string;

  @IsOptional()
  @IsEnum(PropertyRelation)
  relation?: PropertyRelation;

  @IsOptional()
  @IsEnum(OccupantStatus)
  status?: OccupantStatus;
}
