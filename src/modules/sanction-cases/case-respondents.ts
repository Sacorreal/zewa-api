import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { PropertyRelation } from '../properties/entities/property-occupant.entity';
import {
  Property,
  PropertyOccupancy,
} from '../properties/entities/property.entity';
import { registeredOccupantsOf } from './case-occupants';
import type { CaseOwner } from './entities/sanction-case-file.entity';

/** Calidad de los responsables del proceso ([CALIDAD RESPONSABLE]). */
export enum RespondentCapacity {
  Lessee = 'LESSEE',
  Owner = 'OWNER',
}

/** Situación del censo que conviene corregir antes de citar. */
export enum RespondentWarning {
  /** Unidad arrendada sin arrendatarios: el proceso sigue con los propietarios. */
  LeasedWithoutLessees = 'LEASED_WITHOUT_LESSEES',
}

export interface CaseRespondentSet {
  capacity: RespondentCapacity;
  people: CaseOwner[];
  warning: RespondentWarning | null;
}

/**
 * Responsables del proceso de convivencia (quien reside en la unidad): los
 * arrendatarios si la unidad está arrendada y los tiene; si no, los
 * propietarios. Se calculan en vivo hasta que la citación los fija.
 */
@Injectable()
export class CaseRespondents {
  async of(
    manager: EntityManager,
    tenantId: string,
    propertyId: string,
  ): Promise<CaseRespondentSet> {
    const property = await manager
      .getRepository(Property)
      .findOneByOrFail({ id: propertyId, tenantId });
    const leased = property.occupancy === PropertyOccupancy.Leased;
    if (leased) {
      const lessees = await registeredOccupantsOf(
        manager,
        tenantId,
        propertyId,
        PropertyRelation.Lessee,
      );
      if (lessees.length) {
        return {
          capacity: RespondentCapacity.Lessee,
          people: lessees,
          warning: null,
        };
      }
    }
    return {
      capacity: RespondentCapacity.Owner,
      people: await registeredOccupantsOf(
        manager,
        tenantId,
        propertyId,
        PropertyRelation.Owner,
      ),
      warning: leased ? RespondentWarning.LeasedWithoutLessees : null,
    };
  }
}
