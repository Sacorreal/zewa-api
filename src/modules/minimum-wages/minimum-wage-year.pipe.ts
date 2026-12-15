import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import {
  isMinimumWageYear,
  MINIMUM_WAGE_YEAR_ERROR,
} from './minimum-wage.rules';

/** Año de la ruta (`/:year`) dentro del rango admitido. */
@Injectable()
export class MinimumWageYearPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const year = /^\d{4}$/.test(value) ? Number(value) : NaN;
    if (!isMinimumWageYear(year)) {
      throw new BadRequestException(MINIMUM_WAGE_YEAR_ERROR);
    }
    return year;
  }
}
