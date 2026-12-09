import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/**
 * Puerto: si el conjunto tiene habilitada la etapa de conciliación previa
 * ante el comité de convivencia (FLUJO PSC, apartado 3). Una tabla de
 * tasación con conductas que exigen la conciliación solo se confirma con la
 * etapa habilitada. La configuración del conjunto la implementará el flujo
 * PSC y reemplazará el enlace en `FineAssessmentModule`.
 */
export abstract class ConciliationStage {
  abstract isEnabled(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<boolean>;
}

/** Mientras no exista la configuración de la etapa, ningún conjunto la tiene habilitada. */
@Injectable()
export class DisabledConciliationStage extends ConciliationStage {
  isEnabled(): Promise<boolean> {
    return Promise.resolve(false);
  }
}
