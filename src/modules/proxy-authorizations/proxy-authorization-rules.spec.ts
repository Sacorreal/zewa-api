import {
  ProxyAuthorizationScope,
  ProxyAuthorizationStatus,
} from './entities/proxy-authorization.entity';
import { authorizes, proxyDisplayStatus } from './proxy-authorization-rules';

const authorization = {
  status: ProxyAuthorizationStatus.Active,
  validFrom: '2026-01-01',
  validUntil: '2026-12-31',
  propertyId: 'property-1',
  scope: ProxyAuthorizationScope.AssemblyRepresentation,
};
const request = {
  propertyId: 'property-1',
  scope: ProxyAuthorizationScope.AssemblyRepresentation,
  on: '2026-06-15',
};

describe('proxy-authorization-rules', () => {
  it('autoriza dentro de la vigencia, para el mismo inmueble y alcance', () => {
    expect(authorizes(authorization, request)).toBe(true);
  });

  it('un poder vencido no autoriza', () => {
    expect(authorizes(authorization, { ...request, on: '2027-01-01' })).toBe(
      false,
    );
    expect(proxyDisplayStatus(authorization, '2027-01-01')).toBe('EXPIRED');
  });

  it('un poder aún no vigente no autoriza', () => {
    expect(authorizes(authorization, { ...request, on: '2025-12-31' })).toBe(
      false,
    );
    expect(proxyDisplayStatus(authorization, '2025-12-31')).toBe('SCHEDULED');
  });

  it('un poder revocado no autoriza', () => {
    const revoked = {
      ...authorization,
      status: ProxyAuthorizationStatus.Revoked,
    };
    expect(authorizes(revoked, request)).toBe(false);
    expect(proxyDisplayStatus(revoked, request.on)).toBe('REVOKED');
  });

  it('no autoriza sobre otro inmueble', () => {
    expect(
      authorizes(authorization, { ...request, propertyId: 'property-2' }),
    ).toBe(false);
  });

  it('un alcance específico no cubre otro; el general cubre todos', () => {
    const procedures = {
      ...request,
      scope: ProxyAuthorizationScope.AdministrativeProcedures,
    };
    expect(authorizes(authorization, procedures)).toBe(false);
    expect(
      authorizes(
        { ...authorization, scope: ProxyAuthorizationScope.General },
        procedures,
      ),
    ).toBe(true);
  });
});
