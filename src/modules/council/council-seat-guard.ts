import { ConflictException } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';
import {
  type PropertyOccupant,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import {
  CouncilMember,
  SEATED_STATUSES,
} from './entities/council-member.entity';

/**
 * Un propietario nombrado (pendiente o vigente) por este inmueble no sale del
 * censo hasta retirarlo del consejo. Los nombramientos históricos no lo impiden.
 */
export async function assertNotSeatedOnCouncil(
  manager: EntityManager,
  { tenantId, propertyId, membershipId, relation }: PropertyOccupant,
): Promise<void> {
  if (relation !== PropertyRelation.Owner) return;
  const seated = await manager.getRepository(CouncilMember).existsBy({
    tenantId,
    propertyId,
    membershipId,
    status: In(SEATED_STATUSES),
  });
  if (seated) {
    throw new ConflictException(
      'La persona hace parte del consejo de administración por este inmueble. Retírala del consejo antes de quitarla del censo.',
    );
  }
}
