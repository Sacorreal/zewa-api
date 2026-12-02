import { BadRequestException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Property } from './entities/property.entity';

/**
 * Unidad elegida de la estructura del conjunto (nunca de otro conjunto).
 * Responde 400 porque el id viene del cuerpo de la petición.
 */
export async function findTenantProperty(
  manager: EntityManager,
  tenantId: string,
  id: string,
): Promise<Property> {
  const property = await manager
    .getRepository(Property)
    .findOneBy({ tenantId, id });
  if (!property) {
    throw new BadRequestException(
      'La unidad elegida no está en la estructura del conjunto.',
    );
  }
  return property;
}
