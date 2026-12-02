import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  PropertyOccupant,
  PropertyRelation,
} from './entities/property-occupant.entity';

export const NOT_AN_OWNER =
  'La persona elegida no está registrada como propietaria en el censo del conjunto.';

/**
 * Relación de propietario del censo elegida en el cuerpo de la petición,
 * con su persona y su usuario. Solo del conjunto de la sesión (si no, 400).
 */
export async function findTenantOwner(
  manager: EntityManager,
  tenantId: string,
  occupantId: string,
): Promise<PropertyOccupant> {
  const owner = await manager.getRepository(PropertyOccupant).findOne({
    where: { tenantId, id: occupantId, relation: PropertyRelation.Owner },
    relations: { membership: { user: true } },
  });
  if (!owner?.membership?.user) throw new BadRequestException(NOT_AN_OWNER);
  return owner;
}
