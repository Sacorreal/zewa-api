import { memberDisplayName } from '../users/member-display-name';
import type { Membership } from '../users/entities/membership.entity';
import type {
  ProxyAuthorization,
  ProxyAuthorizationScope,
} from './entities/proxy-authorization.entity';
import {
  type ProxyAuthorizationDisplayStatus,
  proxyDisplayStatus,
} from './proxy-authorization-rules';

interface PersonRef {
  membershipId: string | null;
  name: string;
  email: string | null;
}

export interface ProxyAuthorizationView {
  id: string;
  attorney: PersonRef;
  owner: PersonRef;
  property: { id: string; section: string | null; unit: string };
  scope: ProxyAuthorizationScope;
  scopeDetails: string | null;
  validFrom: string;
  validUntil: string;
  status: ProxyAuthorizationDisplayStatus;
  documentName: string;
  documentUrl: string;
  createdAt: Date;
  revokedAt: Date | null;
  revocationReason: string | null;
}

const personRef = (
  membership: Membership | null | undefined,
  fallbackName: string,
): PersonRef => {
  const email = membership?.user?.email ?? null;
  return {
    membershipId: membership?.id ?? null,
    name: membership
      ? memberDisplayName(membership, email ?? fallbackName)
      : fallbackName,
    email,
  };
};

export function toProxyAuthorizationView(
  authorization: ProxyAuthorization,
  documentUrl: string,
): ProxyAuthorizationView {
  const { property, attorney } = authorization;
  if (!property || !attorney) {
    throw new Error('toProxyAuthorizationView requiere inmueble y apoderado.');
  }
  return {
    id: authorization.id,
    attorney: personRef(attorney, ''),
    owner: personRef(authorization.owner, authorization.ownerName),
    property: {
      id: property.id,
      section: property.section,
      unit: property.unit,
    },
    scope: authorization.scope,
    scopeDetails: authorization.scopeDetails,
    validFrom: authorization.validFrom,
    validUntil: authorization.validUntil,
    status: proxyDisplayStatus(authorization),
    documentName: authorization.documentName,
    documentUrl,
    createdAt: authorization.createdAt,
    revokedAt: authorization.revokedAt,
    revocationReason: authorization.revocationReason,
  };
}
