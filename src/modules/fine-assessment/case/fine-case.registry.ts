import { Injectable } from '@nestjs/common';
import type { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import type { FineCaseSource } from './fine-case-file';

/** Fuentes de expedientes a tasar, por tipo de proceso. */
@Injectable()
export class FineCaseRegistry {
  private readonly sources = new Map<SanctionProcessType, FineCaseSource>();

  register(source: FineCaseSource): void {
    if (this.sources.has(source.processType)) {
      throw new Error(
        `Ya hay una fuente de tasación para el tipo "${source.processType}".`,
      );
    }
    this.sources.set(source.processType, source);
  }

  /** `null` si el tipo de proceso aún no se puede tasar. */
  find(type: SanctionProcessType): FineCaseSource | null {
    return this.sources.get(type) ?? null;
  }
}
