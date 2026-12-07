import {
  ROLE_SEED,
  SYSTEM_CAPABILITY_SEED,
} from '../../migrations/1797100000000-RolesAndCapabilities';
import { FINE_CAPABILITY_SEED } from '../../migrations/1797300000000-FineAssessment';
import { MembershipRoleName } from '../users/entities/membership-role.entity';
import {
  CAPABILITY_DOMAIN_PATTERN,
  CAPABILITY_KEY_PATTERN,
  SYSTEM_CAPABILITY_KEYS,
} from './capability-keys';
import { MANUAL_ROLES, requiresContract } from './role-catalog';

/** Capacidades sembradas por todas las migraciones. */
const ALL_CAPABILITY_SEEDS = [
  ...SYSTEM_CAPABILITY_SEED,
  ...FINE_CAPABILITY_SEED,
];

describe('catálogo de roles y capacidades', () => {
  it('la migración siembra exactamente las capacidades que consulta el código', () => {
    const seeded = ALL_CAPABILITY_SEEDS.map(([key]) => key).sort();
    expect(seeded).toEqual([...SYSTEM_CAPABILITY_KEYS].sort());
  });

  it('las capacidades sembradas respetan el formato de clave y dominio', () => {
    for (const [key, domain] of ALL_CAPABILITY_SEEDS) {
      expect(key).toMatch(CAPABILITY_KEY_PATTERN);
      expect(domain).toMatch(CAPABILITY_DOMAIN_PATTERN);
    }
  });

  it('la migración siembra los diez roles del requerimiento', () => {
    expect(ROLE_SEED.map(({ code }) => code).sort()).toEqual(
      Object.values(MembershipRoleName).sort(),
    );
  });

  it('el administrador del conjunto solo asigna los roles sin módulo propio', () => {
    expect([...MANUAL_ROLES].sort()).toEqual(
      [
        MembershipRoleName.ComiteConvivencia,
        MembershipRoleName.Contador,
        MembershipRoleName.Operador,
        MembershipRoleName.Proveedor,
        MembershipRoleName.RevisorFiscal,
      ].sort(),
    );
    expect(requiresContract(MembershipRoleName.Proveedor)).toBe(true);
    expect(requiresContract(MembershipRoleName.Operador)).toBe(false);
    expect(requiresContract(MembershipRoleName.Administrador)).toBe(false);
  });
});
