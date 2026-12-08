import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { Trim } from '../../../shared/http/transforms';
import { PropertyUnitDto } from '../../properties/dto/property.dto';
import { CASE_FILE_LIMITS } from '../../sanction-cases/entities/sanction-case-file.entity';

const ReasonField = (): PropertyDecorator => (target, key) => {
  Trim()(target, key);
  IsString()(target, key);
  IsNotEmpty({ message: 'Escribe el motivo del proceso.' })(target, key);
  MaxLength(CASE_FILE_LIMITS.reason)(target, key);
};

export class CreateIpaBatchDto {
  @IsUUID('all', { message: 'Elige la asamblea.' })
  assemblyId: string;
}

export class AddIpaBatchItemDto {
  @IsUUID('all', { message: 'Elige la unidad.' })
  propertyId: string;

  @ReasonField()
  reason: string;
}

export class UpdateIpaBatchItemDto {
  @ReasonField()
  reason: string;
}

/** Fila de la carga masiva: ubicación según el esquema del conjunto + motivo. */
export class IpaBatchRowDto extends PropertyUnitDto {
  @ReasonField()
  reason: string;
}
