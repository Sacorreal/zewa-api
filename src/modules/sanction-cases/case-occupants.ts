import type { EntityManager } from 'typeorm';
import {
  PropertyOccupant,
  type PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import { MembershipStatus } from '../users/entities/membership.entity';
import { memberDisplayName } from '../users/member-display-name';
import type { CaseOwner } from './entities/sanction-case-file.entity';

/**
 * Personas registradas en el censo con una relación con la unidad, en orden
 * de registro. Incluye las relaciones pendientes de confirmar: la
 * confirmación por correo aún no existe y la notificación no depende de que
 * la persona inicie sesión. Excluye las vinculaciones revocadas.
 */
export async function registeredOccupantsOf(
  manager: EntityManager,
  tenantId: string,
  propertyId: string,
  relation: PropertyRelation,
): Promise<CaseOwner[]> {
  const occupants = await manager.getRepository(PropertyOccupant).find({
    where: { tenantId, propertyId, relation },
    relations: { membership: { user: true } },
    order: { createdAt: 'ASC' },
  });
  return occupants
    .filter(({ membership }) => membership?.status !== MembershipStatus.Revoked)
    .map(({ membership }) => {
      const email = membership!.user?.email ?? null;
      return {
        membershipId: membership!.id,
        name: memberDisplayName(membership!, email ?? ''),
        email,
      };
    });
}
