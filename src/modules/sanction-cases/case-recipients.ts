import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { todayInColombia } from '../../utils/colombia-date';
import { CouncilNotificationRecipient } from '../council/council-notification-recipient';
import {
  PropertyOccupant,
  PropertyRelation,
} from '../properties/entities/property-occupant.entity';
import {
  ProxyAuthorization,
  ProxyAuthorizationScope,
  ProxyAuthorizationStatus,
} from '../proxy-authorizations/entities/proxy-authorization.entity';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import {
  Membership,
  MembershipStatus,
} from '../users/entities/membership.entity';
import { memberDisplayName } from '../users/member-display-name';
import {
  effectiveOnParams,
  effectiveRoleExistsSql,
} from '../users/role-assignment-rules';
import type { CaseOwner } from './entities/sanction-case-file.entity';
import { SanctionRecipientRole } from './entities/sanction-notification.entity';
import type { CaseRecipient } from './sanction-case-notices';

/** Alcances de un poder que cubren los trámites del proceso sancionatorio. */
export const SANCTION_PROXY_SCOPES: readonly ProxyAuthorizationScope[] = [
  ProxyAuthorizationScope.AdministrativeProcedures,
  ProxyAuthorizationScope.General,
];

/**
 * Destinatarios de los correos del expediente: propietarios (fijados al
 * abrirlo), apoderados con poder vigente sobre la unidad, el correo colectivo
 * del Consejo y las personas con rol de administrador o contador.
 */
@Injectable()
export class CaseRecipients {
  constructor(private readonly council: CouncilNotificationRecipient) {}

  /**
   * Propietarios de la unidad registrados en el censo (se fijan al abrir el
   * expediente). Incluye los pendientes de activar su cuenta: el censo los
   * registra con su correo y la notificación no depende de que inicien sesión.
   */
  async ownersOf(
    manager: EntityManager,
    tenantId: string,
    propertyId: string,
  ): Promise<CaseOwner[]> {
    const occupants = await manager.getRepository(PropertyOccupant).find({
      where: {
        tenantId,
        propertyId,
        relation: PropertyRelation.Owner,
      },
      relations: { membership: { user: true } },
      order: { createdAt: 'ASC' },
    });
    return occupants
      .filter(
        ({ membership }) => membership?.status !== MembershipStatus.Revoked,
      )
      .map(({ membership }) => {
        const email = membership!.user?.email ?? null;
        return {
          membershipId: membership!.id,
          name: memberDisplayName(membership!, email ?? ''),
          email,
        };
      });
  }

  /** Propietarios y apoderados: los destinatarios de los actos del expediente. */
  async principalsOf(
    manager: EntityManager,
    tenantId: string,
    propertyId: string,
    owners: readonly CaseOwner[],
  ): Promise<CaseRecipient[]> {
    const ownerRecipients = owners
      .filter((owner): owner is CaseOwner & { email: string } =>
        Boolean(owner.email),
      )
      .map(({ name, email }) => ({
        role: SanctionRecipientRole.Owner,
        name,
        email,
      }));
    return [
      ...ownerRecipients,
      ...(await this.proxiesOf(manager, tenantId, propertyId)),
    ];
  }

  async proxiesOf(
    manager: EntityManager,
    tenantId: string,
    propertyId: string,
    today: string = todayInColombia(),
  ): Promise<CaseRecipient[]> {
    const proxies = await manager
      .getRepository(ProxyAuthorization)
      .createQueryBuilder('proxy')
      .innerJoinAndSelect('proxy.attorney', 'membership')
      .innerJoinAndSelect('membership.user', 'user')
      .where('proxy.tenantId = :tenantId', { tenantId })
      .andWhere('proxy.propertyId = :propertyId', { propertyId })
      .andWhere('proxy.status = :active', {
        active: ProxyAuthorizationStatus.Active,
      })
      .andWhere('proxy.scope IN (:...scopes)', {
        scopes: SANCTION_PROXY_SCOPES,
      })
      .andWhere('proxy.validFrom <= :today AND proxy.validUntil >= :today', {
        today,
      })
      .getMany();
    return proxies.map(({ attorney }) => ({
      role: SanctionRecipientRole.Proxy,
      name: memberDisplayName(attorney!, attorney!.user!.email),
      email: attorney!.user!.email,
    }));
  }

  async councilOf(
    manager: EntityManager,
    tenantId: string,
  ): Promise<CaseRecipient[]> {
    const email = await this.council.emailOf(tenantId, manager);
    return email
      ? [
          {
            role: SanctionRecipientRole.Council,
            name: 'Consejo de Administración',
            email,
          },
        ]
      : [];
  }

  administratorsOf(manager: EntityManager, tenantId: string) {
    return this.withRole(
      manager,
      tenantId,
      MembershipRoleName.Administrador,
      SanctionRecipientRole.Administrator,
    );
  }

  accountantsOf(manager: EntityManager, tenantId: string) {
    return this.withRole(
      manager,
      tenantId,
      MembershipRoleName.Contador,
      SanctionRecipientRole.Accountant,
    );
  }

  /** Administración y Consejo: destinatarios de los avisos internos. */
  async staffOf(
    manager: EntityManager,
    tenantId: string,
  ): Promise<CaseRecipient[]> {
    return [
      ...(await this.councilOf(manager, tenantId)),
      ...(await this.administratorsOf(manager, tenantId)),
    ];
  }

  private async withRole(
    manager: EntityManager,
    tenantId: string,
    role: MembershipRoleName,
    recipientRole: SanctionRecipientRole,
  ): Promise<CaseRecipient[]> {
    const memberships = await manager
      .getRepository(Membership)
      .createQueryBuilder('membership')
      .innerJoinAndSelect('membership.user', 'user')
      .where('membership.tenantId = :tenantId', { tenantId })
      .andWhere('membership.status = :active', {
        active: MembershipStatus.Active,
      })
      .andWhere(effectiveRoleExistsSql('membership', 'roles'), {
        roles: [role],
        ...effectiveOnParams(),
      })
      .getMany();
    return memberships.map((membership) => ({
      role: recipientRole,
      name: memberDisplayName(membership, membership.user!.email),
      email: membership.user!.email,
    }));
  }
}
