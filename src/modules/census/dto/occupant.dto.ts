import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../shared/http/pagination.dto';
import { Trim } from '../../../shared/http/transforms';
import { PropertyCode } from '../../properties/dto/property.dto';
import {
  ToOccupancy,
  ToRelation,
} from '../../properties/dto/property-transforms';
import {
  OccupantStatus,
  PropertyRelation,
} from '../../properties/entities/property-occupant.entity';
import { PropertyOccupancy } from '../../properties/entities/property.entity';
import {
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

  @PhoneField()
  phone?: string | null;
}

export class RegisterOccupantDto extends MemberProfileDto {
  @MemberEmailField()
  email: string;

  @ToRelation()
  @IsEnum(PropertyRelation, {
    message: 'La relación debe ser propietario o arrendatario.',
  })
  relation: PropertyRelation;
}

export class UpdateOccupantDto extends MemberProfileDto {}

/** Fila del CSV del censo: la persona, su inmueble y, opcionalmente, la ocupación. */
export class CensusRowDto extends RegisterOccupantDto {
  /** Opcional aquí: `UnitLocationCsv` la exige según el esquema del conjunto. */
  @IsOptional()
  @PropertyCode('section')
  section: string | null;

  @PropertyCode('unit')
  unit: string;

  @IsOptional()
  @ToOccupancy()
  @IsEnum(PropertyOccupancy, {
    message: 'La ocupación debe ser propietario, arrendatario o desocupado.',
  })
  occupancy?: PropertyOccupancy;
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
