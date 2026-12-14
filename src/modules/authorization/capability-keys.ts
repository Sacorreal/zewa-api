/**
 * Capacidades que consulta el código con `@RequireCapability`. Son las
 * capacidades «de sistema»: se siembran por migración, no se borran y su
 * clave no se edita. Las que cree el SUPERADMIN desde el panel no protegen
 * nada hasta que el código las consulte.
 */
export const Capability = {
  TenantProfileView: 'tenant.profile.view',
  TenantProfileManage: 'tenant.profile.manage',
  TenantDocumentsView: 'tenant.documents.view',
  TenantDocumentsManage: 'tenant.documents.manage',
  StructureView: 'structure.view',
  PropertiesView: 'properties.view',
  PropertiesManage: 'properties.manage',
  CensusView: 'census.view',
  CensusManage: 'census.manage',
  AssembliesView: 'assemblies.view',
  AssembliesManage: 'assemblies.manage',
  CouncilView: 'council.view',
  CouncilManage: 'council.manage',
  CouncilSessionsView: 'council.sessions.view',
  CouncilSessionsManage: 'council.sessions.manage',
  SanctionsView: 'sanctions.view',
  SanctionsManage: 'sanctions.manage',
  SanctionNumberingManage: 'sanctions.numbering.manage',
  SanctionSettingsManage: 'sanctions.settings.manage',
  SanctionsIpaOpen: 'sanctions.ipa.open',
  SanctionsPscOpen: 'sanctions.psc.open',
  SanctionsCouncilDecide: 'sanctions.council.decide',
  SanctionNoticesManage: 'sanctions.notices.manage',
  SanctionAccountingCharge: 'sanctions.accounting.charge',
  SanctionPaymentsManage: 'sanctions.payments.manage',
  SanctionMeasuresManage: 'sanctions.measures.manage',
  DefenseAnalysisManage: 'defense-analysis.manage',
  FinesView: 'fines.view',
  FineScheduleManage: 'fines.schedule.manage',
  FineClassificationManage: 'fines.classification.manage',
  FineClassificationConfirm: 'fines.classification.confirm',
  FineAssessmentConfirm: 'fines.assessment.confirm',
  SanctionConciliationRecord: 'sanctions.conciliation.record',
  MembersView: 'members.view',
  MembersManage: 'members.manage',
  RolesAssign: 'roles.assign',
  ProxyAuthorizationsManage: 'proxy-authorizations.manage',
} as const;

export type CapabilityKey = (typeof Capability)[keyof typeof Capability];

export const SYSTEM_CAPABILITY_KEYS: readonly CapabilityKey[] =
  Object.values(Capability);

/** Formato de una clave: segmentos en minúscula separados por punto (`census.view`). */
export const CAPABILITY_KEY_PATTERN = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
export const CAPABILITY_DOMAIN_PATTERN = /^[a-z][a-z0-9-]*$/;

export const CAPABILITY_LIMITS = {
  key: 80,
  domain: 40,
  name: 120,
  description: 500,
} as const;
