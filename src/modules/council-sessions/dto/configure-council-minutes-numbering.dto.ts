import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';
import { MAX_COUNCIL_MINUTES_NUMBER } from '../council-minutes-code';

export class ConfigureCouncilMinutesNumberingDto {
  @Type(() => Number)
  @IsInt({ message: 'El consecutivo debe ser un número entero.' })
  @Min(1, { message: 'El consecutivo empieza en 1.' })
  @Max(MAX_COUNCIL_MINUTES_NUMBER, {
    message: `El consecutivo no puede superar ${MAX_COUNCIL_MINUTES_NUMBER}.`,
  })
  nextNumber: number;
}
