import { Injectable } from '@nestjs/common';
import type { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { DefenseCaseFileSource } from './defense-case-file';

/** Fuentes de expedientes de descargos por tipo de proceso. */
@Injectable()
export class DefenseCaseFileRegistry {
  private readonly sources = new Map<
    SanctionProcessType,
    DefenseCaseFileSource
  >();

  register(source: DefenseCaseFileSource): void {
    if (this.sources.has(source.processType)) {
      throw new Error(
        `Ya hay una fuente de descargos para el tipo "${source.processType}".`,
      );
    }
    this.sources.set(source.processType, source);
  }

  /** `null` si el tipo de proceso aún no admite descargos. */
  find(type: SanctionProcessType): DefenseCaseFileSource | null {
    return this.sources.get(type) ?? null;
  }
}
