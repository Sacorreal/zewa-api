import { ForbiddenException } from '@nestjs/common';

/** Motivo exacto de una denegación, para que el frontend no tenga que adivinarlo. */
export enum AuthorizationDenyCode {
  CapabilityDenied = 'CAPABILITY_DENIED',
  MembershipInactive = 'MEMBERSHIP_INACTIVE',
  ProxyAuthorizationDenied = 'PROXY_AUTHORIZATION_DENIED',
  SelfManagementForbidden = 'SELF_MANAGEMENT_FORBIDDEN',
}

export const authorizationDenied = (
  code: AuthorizationDenyCode,
  message: string,
): ForbiddenException =>
  new ForbiddenException({
    statusCode: 403,
    error: 'Forbidden',
    code,
    message,
  });
