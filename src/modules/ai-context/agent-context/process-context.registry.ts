import { Injectable } from '@nestjs/common';
import type { ProcessContextSource } from './process-context-source';

export class UnknownProcessContextError extends Error {
  override readonly name = 'UnknownProcessContextError';

  constructor(kind: string) {
    super(`No hay contexto registrado para el proceso "${kind}".`);
  }
}

/** Fuentes de contexto por tipo de proceso; cada módulo de proceso registra la suya. */
@Injectable()
export class ProcessContextRegistry {
  private readonly sources = new Map<string, ProcessContextSource>();

  register(source: ProcessContextSource): void {
    if (this.sources.has(source.kind)) {
      throw new Error(
        `Ya hay una fuente de contexto para el proceso "${source.kind}".`,
      );
    }
    this.sources.set(source.kind, source);
  }

  resolve(kind: string): ProcessContextSource {
    const source = this.sources.get(kind);
    if (!source) throw new UnknownProcessContextError(kind);
    return source;
  }
}
