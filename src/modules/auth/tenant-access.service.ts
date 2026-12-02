import { Injectable } from '@nestjs/common';
import {
  AuthorizationDenyCode,
  authorizationDenied,
} from '../authorization/authorization-errors';
import { EffectiveAuthorizationService } from '../authorization/effective-authorization.service';
import { MembershipsService } from '../users/memberships.service';
import type { TenantContext } from './auth.types';

const NO_ACCESS_MESSAGE =
  'No tienes acceso a este conjunto o se encuentra suspendido.';

/**
 * Resuelve el tenant de operación exclusivamente desde la membresía del
 * usuario, con sus roles vigentes y la unión de sus capacidades (RF-07).
 * Sin membresía activa o sin ningún rol vigente no hay acceso.
 */
@Injectable()
export class TenantAccessService {
  constructor(
    private readonly memberships: MembershipsService,
    private readonly authorization: EffectiveAuthorizationService,
  ) {}

  async resolve(
    userId: string,
    tenantId: string | null,
  ): Promise<TenantContext> {
    if (!tenantId) throw denied();

    const membership = await this.memberships.findOperable(userId, tenantId);
    if (!membership) throw denied();

    const { roles, capabilities } = await this.authorization.forMembership(
      membership.id,
    );
    if (roles.length === 0) throw denied();

    return {
      tenantId: membership.tenantId,
      membershipId: membership.id,
      roles,
      capabilities,
    };
  }
}

const denied = () =>
  authorizationDenied(
    AuthorizationDenyCode.MembershipInactive,
    NO_ACCESS_MESSAGE,
  );
