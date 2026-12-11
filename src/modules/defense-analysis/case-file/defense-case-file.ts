import type { ContextDocumentRef } from '../../ai-context/agent-context/agent-context.types';
import type { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { DefenseStage } from '../defense-stage';

/**
 * Expediente de descargos de un proceso, tal como lo analiza el agente. Lo
 * arma la fuente del tipo de proceso (IPA, PSC), que conoce el objeto del
 * proceso y qué presentó el investigado.
 */
export interface DefenseCaseFile {
  processId: string;
  processType: SanctionProcessType;
  processCode: string;
  /** Escrito que se analiza: descargos o recurso de reposición. */
  stage: DefenseStage;
  /**
   * Capa de proceso del contexto normativo (en IPA, la asamblea del proceso:
   * nunca la de otra); `null` si el tipo de proceso no la tiene.
   */
  processContext: { kind: string; referenceId: string } | null;
  /** Quien presenta el escrito: nombre y calidad («propietario», «arrendatario»). */
  respondent: { name: string; capacity: string };
  /** «Torre 3 - Apartamento 101». */
  unitLocation: string;
  /** Objeto del proceso en líneas del resumen (la asamblea, o el hecho con modo, tiempo y lugar). */
  matter: string[];
  /** Motivo con el que se abrió el proceso (comentario o descripción del administrador). */
  allegation: string | null;
  /** Notificación del acto que se contesta (citación o resolución). */
  notifiedAt: Date | null;
  submittedAt: Date;
  /** Escrito del investigado (descargos o recurso). */
  statement: string;
  /** Pruebas del expediente aportadas por la administración (PSC: las del registro del hecho). */
  caseEvidence: ContextDocumentRef[];
  /** Pruebas aportadas con el escrito. */
  evidence: ContextDocumentRef[];
}

/**
 * Punto de extensión: cada tipo de proceso que admite descargos registra su
 * fuente en `DefenseCaseFileRegistry` desde su módulo (`onModuleInit`).
 *
 * La implementación debe comprobar que el proceso pertenezca a `tenantId` y
 * devolver `null` si aún no hay un escrito presentado en esa etapa.
 */
export abstract class DefenseCaseFileSource {
  abstract readonly processType: SanctionProcessType;

  abstract load(
    tenantId: string,
    processId: string,
    stage: DefenseStage,
  ): Promise<DefenseCaseFile | null>;
}
