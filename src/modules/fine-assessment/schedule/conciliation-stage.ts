import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/**
 * Configuración del conjunto que dice si tiene habilitada la etapa de
 * conciliación previa ante el comité de convivencia (FLUJO PSC, apartado 3).
 * La implementa el flujo PSC.
 */
export interface ConciliationStageSource {
  isEnabled(tenantId: string, manager?: EntityManager): Promise<boolean>;
}

/**
 * Punto de extensión: una tabla de tasación con conductas que exigen la
 * conciliación solo se confirma con la etapa habilitada. El flujo PSC
 * registra su configuración en `onModuleInit`; sin ella, ningún conjunto
 * tiene la etapa habilitada.
 */
@Injectable()
export class ConciliationStage {
  private source: ConciliationStageSource | null = null;

  register(source: ConciliationStageSource): void {
    this.source = source;
  }

  isEnabled(tenantId: string, manager?: EntityManager): Promise<boolean> {
    return this.source?.isEnabled(tenantId, manager) ?? Promise.resolve(false);
  }
}
