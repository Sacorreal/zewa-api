import type { DocumentOmission } from '../../../shared/ai';

/** De dónde sale cada documento entregado al agente. */
export enum DefenseSourceRole {
  /** Contexto ZEWA (p. ej. Ley 675 de 2001). */
  Platform = 'PLATFORM',
  /** Reglamento de propiedad horizontal, manual de convivencia... */
  Tenant = 'TENANT',
  /** Convocatoria, acta y anexos de la asamblea del proceso. */
  Assembly = 'ASSEMBLY',
  /** Pruebas aportadas por el propietario. */
  Evidence = 'EVIDENCE',
}

export const NORMATIVE_ROLES: readonly DefenseSourceRole[] = [
  DefenseSourceRole.Platform,
  DefenseSourceRole.Tenant,
  DefenseSourceRole.Assembly,
];

/**
 * Documento del análisis con la etiqueta que vio el modelo (`D1`, `P1`...).
 * Se guarda con el concepto: deja constancia de qué versión de cada documento
 * se consultó y de lo que no se pudo leer.
 */
export interface DefenseSource {
  label: string;
  role: DefenseSourceRole;
  documentId: string;
  name: string;
  fileName: string;
  /** `null` si el modelo lo recibió. */
  omission: DocumentOmission | null;
}

export const isNormative = (source: DefenseSource): boolean =>
  NORMATIVE_ROLES.includes(source.role);
