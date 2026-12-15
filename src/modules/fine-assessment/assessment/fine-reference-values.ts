import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { colombiaYearOf } from '../../../utils/colombia-date';
import { MinimumWagesService } from '../../minimum-wages/minimum-wages.service';
import type { FineReferences } from '../rules/fine-calculator';

/**
 * Valores de referencia de ZEWA con los que se tasa: los del año de la
 * imposición, que es el de la tasación en Colombia (no el del hecho).
 */
@Injectable()
export class FineReferenceValues {
  constructor(private readonly minimumWages: MinimumWagesService) {}

  async current(
    manager?: EntityManager,
    now: Date = new Date(),
  ): Promise<FineReferences> {
    const year = colombiaYearOf(now);
    return {
      year,
      minimumWage: await this.minimumWages.amountOf(year, manager),
    };
  }
}
