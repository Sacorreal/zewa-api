import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { todayInColombia } from '../../utils/colombia-date';
import {
  AuthorizationDenyCode,
  authorizationDenied,
} from '../authorization/authorization-errors';
import {
  Membership,
  MembershipStatus,
} from '../users/entities/membership.entity';
import {
  ProxyAuthorization,
  type ProxyAuthorizationScope,
} from './entities/proxy-authorization.entity';
import { authorizes } from './proxy-authorization-rules';

export interface ProxyRequest {
  tenantId: string;
  attorneyMembershipId: string;
  propertyId: string;
  scope: ProxyAuthorizationScope;
  /** Fecha de la operación; por defecto, hoy en Colombia. */
  on?: string;
}

export const PROXY_NOT_AUTHORIZED =
  'La persona no tiene una autorización de apoderado vigente para ese inmueble y alcance.';

const OPERABLE_STATUSES: readonly MembershipStatus[] = [
  MembershipStatus.Pending,
  MembershipStatus.Active,
];

/**
 * CA-09: tener el rol APODERADO no basta; toda operación en nombre de un
 * propietario se valida contra una autorización vigente del inmueble cuyo
 * alcance la cubra. La usan los flujos que admitan actuar por un propietario.
 */
@Injectable()
export class ProxyAuthorizationPolicy {
  constructor(private readonly dataSource: DataSource) {}

  async assertAuthorized(request: ProxyRequest): Promise<ProxyAuthorization> {
    const { tenantId, attorneyMembershipId, propertyId, scope } = request;
    const on = request.on ?? todayInColombia();

    const attorney = await this.dataSource
      .getRepository(Membership)
      .findOneBy({ id: attorneyMembershipId, tenantId });
    const candidates =
      attorney && OPERABLE_STATUSES.includes(attorney.status)
        ? await this.dataSource.getRepository(ProxyAuthorization).findBy({
            tenantId,
            attorneyMembershipId,
            propertyId,
          })
        : [];

    const match = candidates.find((authorization) =>
      authorizes(authorization, { propertyId, scope, on }),
    );
    if (!match) {
      throw authorizationDenied(
        AuthorizationDenyCode.ProxyAuthorizationDenied,
        PROXY_NOT_AUTHORIZED,
      );
    }
    return match;
  }
}
