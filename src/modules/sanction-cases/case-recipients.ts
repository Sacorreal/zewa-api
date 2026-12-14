import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { todayInColombia } from '../../utils/colombia-date';
import { CouncilNotificationRecipient } from '../council/council-notification-recipient';
import { PropertyRelation } from '../properties/entities/property-occupant.entity';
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
import {
  type CaseAudience,
  caseAudience,
  type CaseParties,
} from './case-audience';
import { registeredOccupantsOf } from './case-occupants';
import type { CaseOwner } from './entities/sanction-case-file.entity';
import { SanctionRecipientRole } from './entities/sanction-notification.entity';
import type { CaseRecipient } from './sanction-case-notices';

/** Alcances de un poder que cubren los trámites del proceso sancionatorio. */
export const SANCTION_PROXY_SCOPES: readonly ProxyAuthorizationScope[] = [
  ProxyAuthorizationScope.AdministrativeProcedures,
  ProxyAuthorizationScope.General,
];

/**
 * Destinatarios de los correos del expediente: responsables (fijados en el
 * expediente), apoderados con poder vigente sobre la unidad, copias
 * informativas, el correo colectivo del Consejo y las personas con rol de
 * administrador o contador.
 */
@Injectable()
export class CaseRecipients {
  constructor(private readonly council: CouncilNotificationRecipient) {}

  /**
   * Propietarios de la unidad registrados en el censo (se fijan al abrir el
   * expediente). Incluye los pendientes de activar su cuenta: el censo los
   * registra con su correo y la notificación no depende de que inicien sesión.
   */
  ownersOf(
    manager: EntityManager,
    tenantId: string,
    propertyId: string,
  ): Promise<CaseOwner[]> {
    return registeredOccupantsOf(
      manager,
      tenantId,
      propertyId,
      PropertyRelation.Owner,
    );
  }

  /** Destinatarios de los actos: responsables, apoderados y copias informativas. */
  async audienceOf(
    manager: EntityManager,
    tenantId: string,
    propertyId: string,
    parties: CaseParties,
  ): Promise<CaseAudience> {
    return caseAudience(
      parties,
      await this.proxiesOf(manager, tenantId, propertyId),
    );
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

  /**
   * Miembros vigentes del comité de convivencia (conciliación PSC); con
   * `membershipIds`, solo esas personas si lo son.
   */
  committeeOf(
    manager: EntityManager,
    tenantId: string,
    membershipIds?: readonly string[],
  ) {
    return this.withRole(
      manager,
      tenantId,
      MembershipRoleName.ComiteConvivencia,
      SanctionRecipientRole.Committee,
      membershipIds,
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
    membershipIds?: readonly string[],
  ): Promise<CaseRecipient[]> {
    if (membershipIds && !membershipIds.length) return [];
    const memberships = await manager
      .getRepository(Membership)
      .createQueryBuilder('membership')
      .innerJoinAndSelect('membership.user', 'user')
      .where('membership.tenantId = :tenantId', { tenantId })
      .andWhere(
        membershipIds ? 'membership.id IN (:...membershipIds)' : 'TRUE',
        {
          membershipIds,
        },
      )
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
