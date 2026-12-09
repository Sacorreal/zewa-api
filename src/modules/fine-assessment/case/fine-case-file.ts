import type { EntityManager } from 'typeorm';
import type { ContextDocumentRef } from '../../ai-context/agent-context/agent-context.types';
import type { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { FinePrecedent } from '../rules/fine-calculator';
import type { FineRule } from '../rules/fine-rule';

/**
 * Expediente de un proceso, tal como lo tasa el sistema. Lo arma la fuente
 * del tipo de proceso (flujo IPA o PSC), que conoce la cuota de la unidad,
 * los antecedentes en firme y lo que alegó el administrador.
 */
export interface FineCaseFile {
  processId: string;
  processCode: string;
  type: SanctionProcessType;
  /** Fecha del hecho, `AAAA-MM-DD` (en IPA, la de la asamblea). */
  occurredOn: string;
  /** Solo IPA: la asamblea del proceso. */
  assemblyId: string | null;
  propertyId: string;
  /** Membresías de los propietarios de la unidad a la fecha del hecho. */
  ownerIds: string[];
  /**
   * Membresías de los responsables del proceso: en PSC, los arrendatarios si
   * la unidad está arrendada y, si no, los propietarios; en IPA, los propietarios.
   */
  respondentIds: string[];
  /** «Torre 3 - Apartamento 101». */
  unitLocation: string;
  /** Cuota mensual de expensa común de la unidad, en pesos; `null` si no está registrada. */
  monthlyFee: number | null;
  /**
   * Regla de respaldo cuando el conjunto no tiene tabla confirmada (en IPA,
   * la constante [EQUIVALENCIA SANCION] con su fundamento).
   */
  fallbackRule: FineRule | null;
  /** Solo sanciones **en firme** (no revocadas, vencidas, suspendidas ni en trámite). */
  precedents: FinePrecedent[];
  /** Multas sucesivas ya impuestas por el mismo incumplimiento persistente, en pesos. */
  successiveAmounts: number[];
  /** Solo PSC: motivo registrado por el administrador. */
  allegation: string | null;
  /** Solo PSC: descargos del propietario, si los hay. */
  statement: string | null;
  /** Solo PSC: pruebas del expediente. */
  evidence: ContextDocumentRef[];
  /** Solo PSC: si se registró parte afectada (condición de la conciliación previa). */
  hasAffectedParty: boolean;
  /** Solo PSC: expediente conciliado cuyo acuerdo se incumplió, si de ahí nace este. */
  breachedAgreementOf: string | null;
}

/**
 * Punto de extensión: cada tipo de proceso registra su fuente en
 * `FineCaseRegistry` desde su módulo (`onModuleInit`). La implementación
 * debe comprobar que el proceso pertenezca a `tenantId` y leer con `manager`
 * si se lo pasan (el flujo tasa dentro de la transacción que abre el proceso).
 */
export abstract class FineCaseSource {
  abstract readonly processType: SanctionProcessType;

  abstract load(
    tenantId: string,
    processId: string,
    manager?: EntityManager,
  ): Promise<FineCaseFile | null>;
}
