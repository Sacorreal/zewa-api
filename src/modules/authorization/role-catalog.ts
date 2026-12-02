import { MembershipRoleName } from '../users/entities/membership-role.entity';

/**
 * Información complementaria de cada rol (requerimiento ROLES, 5.1). Cada
 * tipo vive en su propia entidad o módulo, nunca en la asignación del rol.
 */
export enum RoleComplementKind {
  /** Relación con inmuebles en el censo (`property_occupants`). */
  Occupancy = 'OCCUPANCY',
  /** Nombramiento en el consejo (`council_members`). */
  CouncilSeat = 'COUNCIL_SEAT',
  /** Autorizaciones de representación (`proxy_authorizations`). */
  ProxyAuthorization = 'PROXY_AUTHORIZATION',
  /** Contrato o nombramiento (`role_assignment_contracts`). */
  Contract = 'CONTRACT',
  /** Solo el periodo de designación (vigencia de la asignación y notas). */
  Term = 'TERM',
  None = 'NONE',
}

/** Quién otorga y revoca el rol dentro del conjunto. */
export enum RoleManager {
  /** Lo asigna el administrador desde «Roles y responsabilidades». */
  Manual = 'MANUAL',
  Census = 'CENSUS',
  Council = 'COUNCIL',
  ProxyAuthorizations = 'PROXY_AUTHORIZATIONS',
  /** Se fija al dar de alta el cliente (acceso por NIT). */
  Platform = 'PLATFORM',
}

interface RolePolicy {
  complement: RoleComplementKind;
  manager: RoleManager;
}

export const ROLE_POLICIES: Readonly<Record<MembershipRoleName, RolePolicy>> = {
  [MembershipRoleName.Administrador]: {
    complement: RoleComplementKind.Contract,
    manager: RoleManager.Platform,
  },
  [MembershipRoleName.Contador]: {
    complement: RoleComplementKind.Contract,
    manager: RoleManager.Manual,
  },
  [MembershipRoleName.RevisorFiscal]: {
    complement: RoleComplementKind.Contract,
    manager: RoleManager.Manual,
  },
  [MembershipRoleName.Proveedor]: {
    complement: RoleComplementKind.Contract,
    manager: RoleManager.Manual,
  },
  [MembershipRoleName.Operador]: {
    complement: RoleComplementKind.None,
    manager: RoleManager.Manual,
  },
  [MembershipRoleName.Residente]: {
    complement: RoleComplementKind.Occupancy,
    manager: RoleManager.Census,
  },
  [MembershipRoleName.Propietario]: {
    complement: RoleComplementKind.Occupancy,
    manager: RoleManager.Census,
  },
  [MembershipRoleName.Apoderado]: {
    complement: RoleComplementKind.ProxyAuthorization,
    manager: RoleManager.ProxyAuthorizations,
  },
  [MembershipRoleName.ConsejoAdministracion]: {
    complement: RoleComplementKind.CouncilSeat,
    manager: RoleManager.Council,
  },
  [MembershipRoleName.ComiteConvivencia]: {
    complement: RoleComplementKind.Term,
    manager: RoleManager.Manual,
  },
};

export const isManualRole = (role: MembershipRoleName): boolean =>
  ROLE_POLICIES[role].manager === RoleManager.Manual;

export const MANUAL_ROLES: readonly MembershipRoleName[] =
  Object.values(MembershipRoleName).filter(isManualRole);

/** Roles manuales cuya asignación exige los datos del contrato. */
export const requiresContract = (role: MembershipRoleName): boolean =>
  isManualRole(role) &&
  ROLE_POLICIES[role].complement === RoleComplementKind.Contract;

const MANAGER_MESSAGES: Record<RoleManager, string> = {
  [RoleManager.Manual]: '',
  [RoleManager.Census]: 'Este rol lo otorga y retira el censo del conjunto.',
  [RoleManager.Council]:
    'Este rol lo otorga la aceptación del nombramiento en el consejo y lo retira el retiro del consejo.',
  [RoleManager.ProxyAuthorizations]:
    'Este rol lo otorgan y retiran las autorizaciones de apoderado.',
  [RoleManager.Platform]:
    'El rol de administrador lo gestiona ZEWA al configurar el conjunto.',
};

/** Por qué un rol no se asigna ni se revoca a mano (vacío si es manual). */
export const managedRoleMessage = (role: MembershipRoleName): string =>
  MANAGER_MESSAGES[ROLE_POLICIES[role].manager];
