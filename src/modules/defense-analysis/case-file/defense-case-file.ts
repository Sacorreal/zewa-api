import type { ContextDocumentRef } from '../../ai-context/agent-context/agent-context.types';
import type { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { DefenseStage } from '../defense-stage';

/**
 * Expediente de descargos de un proceso, tal como lo analiza el agente. Lo
 * arma la fuente del tipo de proceso (p. ej. el flujo IPA), que conoce de
 * qué asamblea se trata y qué presentó el propietario.
 */
export interface DefenseCaseFile {
  processId: string;
  processCode: string;
  /** Escrito que se analiza: descargos o recurso de reposición. */
  stage: DefenseStage;
  /** Asamblea objeto del proceso: su marco particular es la capa de proceso del contexto. */
  assembly: {
    id: string;
    code: string;
    /** `AAAA-MM-DD`. */
    heldOn: string;
  };
  ownerName: string;
  /** «Torre 3 - Apartamento 101». */
  unitLocation: string;
  /** Motivo con el que se abrió el proceso (comentario del administrador). */
  allegation: string | null;
  /** Notificación del acto que se contesta (citación o resolución). */
  notifiedAt: Date | null;
  submittedAt: Date;
  /** Escrito del propietario (descargos o recurso). */
  statement: string;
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
