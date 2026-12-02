import { MembershipRoleName } from '../users/entities/membership-role.entity';
import { unionOf } from './effective-authorization.service';

describe('unionOf', () => {
  it('acumula las capacidades de todos los roles sin repetir', () => {
    expect(
      unionOf([
        { role: MembershipRoleName.Contador, capability: 'census.view' },
        { role: MembershipRoleName.Contador, capability: 'assemblies.view' },
        { role: MembershipRoleName.Operador, capability: 'census.view' },
        { role: MembershipRoleName.Operador, capability: 'council.view' },
      ]),
    ).toEqual({
      roles: [MembershipRoleName.Contador, MembershipRoleName.Operador],
      capabilities: ['assemblies.view', 'census.view', 'council.view'],
    });
  });

  it('un rol sin capacidades cuenta como rol, sin conceder permisos', () => {
    expect(
      unionOf([{ role: MembershipRoleName.Residente, capability: null }]),
    ).toEqual({ roles: [MembershipRoleName.Residente], capabilities: [] });
  });
});
