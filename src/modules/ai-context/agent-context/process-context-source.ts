import type { ContextDocumentRef } from './agent-context.types';

/**
 * Punto de extensión de la capa de proceso. Cada tipo de proceso (p. ej. el
 * sancionatorio por inasistencia a la asamblea) implementa su fuente y la
 * registra en `ProcessContextRegistry` desde su módulo (`onModuleInit`).
 *
 * La implementación debe comprobar que `referenceId` pertenezca a `tenantId`.
 */
export abstract class ProcessContextSource {
  /** Identificador estable del tipo de proceso. */
  abstract readonly kind: string;
  /** Título de la capa (p. ej. «Proceso sancionatorio por inasistencia»). */
  abstract readonly title: string;

  abstract loadDocuments(
    tenantId: string,
    referenceId: string,
  ): Promise<ContextDocumentRef[]>;
}
