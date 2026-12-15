import { IsInt, Max, Min } from 'class-validator';
import { MINIMUM_WAGE_LIMITS } from '../minimum-wage.rules';

export class SetMinimumWageDto {
  /** Pesos enteros. */
  @IsInt({ message: 'El salario mínimo va en pesos enteros.' })
  @Min(1, { message: 'El salario mínimo debe ser mayor que cero.' })
  @Max(MINIMUM_WAGE_LIMITS.maxAmount)
  amount: number;
}
