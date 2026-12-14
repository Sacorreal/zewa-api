import {
  ROLE_SEED,
  SYSTEM_CAPABILITY_SEED,
} from '../../migrations/1797100000000-RolesAndCapabilities';
import { FINE_CAPABILITY_SEED } from '../../migrations/1797300000000-FineAssessment';
import {
  ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  SANCTION_FLOW_CAPABILITY_SEED,
  SANCTION_FLOW_ROLE_GRANTS,
} from '../../migrations/1797500000000-SanctionFlow';
import {
  PSC_ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  PSC_CAPABILITY_SEED,
  PSC_ROLE_GRANTS,
} from '../../migrations/1797700000000-PscFineCapabilities';
import { PSC_REGISTRATION_CAPABILITY_SEED } from '../../migrations/1797900000000-PscRegistration';
import { MEASURE_CAPABILITY_SEED } from '../../migrations/1798400000000-SanctionFirmness';
import {
  COUNCIL_SESSION_ADMINISTRATOR_EXCLUDED_CAPABILITIES,
  COUNCIL_SESSION_CAPABILITY_SEED,
  COUNCIL_SESSION_ROLE_GRANTS,
} from '../../migrations/1798600000000-CouncilSessions';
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
  ...SANCTION_FLOW_CAPABILITY_SEED,
  ...PSC_CAPABILITY_SEED,
  ...PSC_REGISTRATION_CAPABILITY_SEED,
  ...MEASURE_CAPABILITY_SEED,
  ...COUNCIL_SESSION_CAPABILITY_SEED,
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

  it('el reparto del flujo sancionatorio solo usa capacidades sembradas', () => {
    const known = new Set<string>(SYSTEM_CAPABILITY_KEYS);
    const granted = [
      ...Object.values(SANCTION_FLOW_ROLE_GRANTS).flat(),
      ...ADMINISTRATOR_EXCLUDED_CAPABILITIES,
      ...Object.values(PSC_ROLE_GRANTS).flat(),
      ...PSC_ADMINISTRATOR_EXCLUDED_CAPABILITIES,
      ...Object.values(COUNCIL_SESSION_ROLE_GRANTS).flat(),
      ...COUNCIL_SESSION_ADMINISTRATOR_EXCLUDED_CAPABILITIES,
    ];
    expect(granted.filter((key) => !known.has(key))).toEqual([]);
    expect(SANCTION_FLOW_ROLE_GRANTS.ADMINISTRADOR).not.toContain(
      'sanctions.council.decide',
    );
  });

  it('confirmar la clasificación y fijar el valor PSC son solo del Consejo', () => {
    expect(PSC_ADMINISTRATOR_EXCLUDED_CAPABILITIES).toEqual(
      expect.arrayContaining([
        'fines.classification.confirm',
        'fines.assessment.confirm',
      ]),
    );
    expect(PSC_ROLE_GRANTS.CONSEJO_ADMINISTRACION).toEqual(
      expect.arrayContaining([
        'fines.classification.manage',
        'fines.classification.confirm',
        'fines.assessment.confirm',
      ]),
    );
    expect(PSC_ROLE_GRANTS.COMITE_CONVIVENCIA).toEqual([
      'sanctions.conciliation.record',
    ]);
  });

  it('gestionar las sesiones del Consejo es solo del Consejo; el administrador consulta', () => {
    expect(COUNCIL_SESSION_ADMINISTRATOR_EXCLUDED_CAPABILITIES).toEqual([
      'council.sessions.manage',
    ]);
    expect(COUNCIL_SESSION_ROLE_GRANTS.ADMINISTRADOR).toEqual([
      'council.sessions.view',
    ]);
    expect(COUNCIL_SESSION_ROLE_GRANTS.CONSEJO_ADMINISTRACION).toEqual(
      expect.arrayContaining([
        'council.sessions.view',
        'council.sessions.manage',
      ]),
    );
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
