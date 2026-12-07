import {
  type DocumentOmission,
  type LlmContentPart,
  prepareDocuments,
} from '../../../shared/ai';
import {
  type ContextDocumentRef,
  type ContextLayer,
  ContextLayerScope,
} from '../agent-context/agent-context.types';
import type { NormativeCitation } from './structured-output';

/** De dónde sale cada documento entregado a un agente. */
export enum SourceRole {
  /** Contexto ZEWA (p. ej. Ley 675 de 2001). */
  Platform = 'PLATFORM',
  /** Reglamento de propiedad horizontal, manual de convivencia... */
  Tenant = 'TENANT',
  /** Convocatoria, acta y anexos de la asamblea del proceso. */
  Assembly = 'ASSEMBLY',
  /** Pruebas del expediente. */
  Evidence = 'EVIDENCE',
}

export const NORMATIVE_ROLES: readonly SourceRole[] = [
  SourceRole.Platform,
  SourceRole.Tenant,
  SourceRole.Assembly,
];

const LAYER_ROLES: Record<ContextLayerScope, SourceRole> = {
  [ContextLayerScope.Platform]: SourceRole.Platform,
  [ContextLayerScope.Tenant]: SourceRole.Tenant,
  [ContextLayerScope.Process]: SourceRole.Assembly,
};

/**
 * Documento con la etiqueta que vio el modelo (`D1`, `P1`...). Se guarda con
 * el resultado: deja constancia de qué versión de cada documento se consultó
 * y de lo que no se pudo leer.
 */
export interface LabeledSource {
  label: string;
  role: SourceRole;
  documentId: string;
  name: string;
  fileName: string;
  /** Huella de la versión del archivo (cambia al reemplazarlo); `null` si la fuente no la da. */
  fingerprint?: string | null;
  /** `null` si el modelo lo recibió. */
  omission: DocumentOmission | null;
}

export const isNormative = (source: LabeledSource): boolean =>
  NORMATIVE_ROLES.includes(source.role);

/** Documento listo para la petición: su ficha y, si se pudo leer, su contenido. */
export interface PromptDocument {
  source: LabeledSource;
  part: LlmContentPart | null;
}

interface LabeledRef {
  label: string;
  role: SourceRole;
  ref: ContextDocumentRef;
}

/** Normas primero, de lo general a lo específico (`D1..`), luego las pruebas (`P1..`). */
export function labelDocuments(
  layers: readonly ContextLayer[],
  evidence: readonly ContextDocumentRef[] = [],
): LabeledRef[] {
  const normative = layers.flatMap(({ scope, documents }) =>
    documents.map((ref) => ({ role: LAYER_ROLES[scope], ref })),
  );
  return [
    ...normative.map((document, index) => ({
      ...document,
      label: `D${index + 1}`,
    })),
    ...evidence.map((ref, index) => ({
      role: SourceRole.Evidence,
      ref,
      label: `P${index + 1}`,
    })),
  ];
}

/** Lee los documentos dentro del presupuesto y los deja listos para la petición. */
export async function preparePromptDocuments(
  labeled: readonly LabeledRef[],
  budgetBytes: number,
): Promise<PromptDocument[]> {
  const prepared = await prepareDocuments(
    labeled.map(({ ref }) => ref),
    budgetBytes,
  );
  return prepared.map(({ part, omission }, index) => {
    const { label, role, ref } = labeled[index];
    return {
      source: {
        label,
        role,
        documentId: ref.id,
        name: ref.name,
        fileName: ref.fileName,
        fingerprint: ref.fingerprint ?? null,
        omission,
      },
      part,
    };
  });
}

export function promptDocumentHeader({ source }: PromptDocument): string {
  const status = source.omission
    ? `NO DISPONIBLE PARA LECTURA (${source.omission})`
    : 'contenido a continuación';
  return `[${source.label}] ${source.name} — archivo: ${source.fileName} — ${status}`;
}

/** Fuentes que el modelo realmente recibió, por etiqueta. */
export const deliveredSources = (
  sources: readonly LabeledSource[],
): Map<string, LabeledSource> =>
  new Map(
    sources
      .filter((source) => source.omission === null)
      .map((source) => [source.label, source]),
  );

export interface VerifiedCitation extends NormativeCitation {
  documentId: string;
  documentName: string;
}

export interface CitationCheck {
  citations: VerifiedCitation[];
  /** Etiquetas descartadas: no corresponden a un documento normativo recibido. */
  discarded: string[];
}

/** Solo valen las citas a documentos normativos que el modelo recibió. */
export function verifyCitations(
  citations: readonly NormativeCitation[],
  sources: readonly LabeledSource[],
  accepts: (source: LabeledSource) => boolean = isNormative,
): CitationCheck {
  const available = deliveredSources(sources);
  const check: CitationCheck = { citations: [], discarded: [] };
  for (const citation of citations) {
    const source = available.get(citation.documentLabel);
    if (!source || !accepts(source)) {
      check.discarded.push(citation.documentLabel);
      continue;
    }
    check.citations.push({
      ...citation,
      documentId: source.documentId,
      documentName: source.name,
    });
  }
  return check;
}

export const discardedCitationNotice = (label: string): string =>
  `Se descartó una cita a «${label}», que no corresponde a un documento normativo consultado.`;
