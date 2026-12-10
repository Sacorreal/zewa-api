import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from '../../../shared/http/transforms';
import { COUNCIL_AUTHORITY_LIMITS } from '../council-authority';
import {
  IPA_FINE_LIMITS,
  IPA_FINE_UNITS,
  type IpaFineUnit,
} from '../ipa-fine-setting';
import { SANCTION_SCHEDULE_LIMITS } from '../sanction-schedule';

const ScheduleDays = () => (target: object, propertyKey: string) => {
  Type(() => Number)(target, propertyKey);
  IsInt({ message: 'Cada plazo debe ser un número entero de días hábiles.' })(
    target,
    propertyKey,
  );
  Min(SANCTION_SCHEDULE_LIMITS.min)(target, propertyKey);
  Max(SANCTION_SCHEDULE_LIMITS.max)(target, propertyKey);
};

export class UpdateSanctionScheduleDto {
  @ScheduleDays()
  councilResponseDays: number;

  @ScheduleDays()
  ipaDefenseDays: number;

  @ScheduleDays()
  pscDefenseDays: number;

  @ScheduleDays()
  appealDays: number;

  @ScheduleDays()
  committeeConciliationDays: number;
}

export class UpdateIpaFineSettingDto {
  @IsIn(IPA_FINE_UNITS, { message: 'Elige cuotas o porcentaje.' })
  unit: IpaFineUnit;

  @Type(() => Number)
  @IsInt({ message: 'El valor debe ser un número entero.' })
  value: number;

  @Trim()
  @IsString()
  @MaxLength(IPA_FINE_LIMITS.basis)
  basis: string;
}

export class UpdateCouncilAuthorityDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Indica el documento que delega la facultad.' })
  @MaxLength(COUNCIL_AUTHORITY_LIMITS.document)
  document: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Indica el artículo que delega la facultad.' })
  @MaxLength(COUNCIL_AUTHORITY_LIMITS.article)
  article: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(COUNCIL_AUTHORITY_LIMITS.numeral)
  numeral?: string | null;
}
