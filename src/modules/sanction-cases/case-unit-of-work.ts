import { Injectable, Logger } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { type CaseContext, loadCase } from './flow/case-context';

/**
 * Contexto de una acción del expediente: la transacción, los archivos subidos
 * durante ella (se borran si falla) y lo que debe ocurrir tras el commit
 * (correos), que nunca sale si la transacción se revierte.
 */
export interface CaseWork {
  readonly tenantId: string;
  readonly manager: EntityManager;
  trackUpload(key: string): void;
  afterCommit(task: () => unknown): void;
}

@Injectable()
export class CaseUnitOfWork {
  private readonly logger = new Logger(CaseUnitOfWork.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
  ) {}

  async run<T>(
    tenantId: string,
    operation: (work: CaseWork) => Promise<T>,
  ): Promise<T> {
    const uploadedKeys: string[] = [];
    const tasks: (() => unknown)[] = [];
    let result: T;
    try {
      result = await this.dataSource.transaction((manager) =>
        operation({
          tenantId,
          manager,
          trackUpload: (key) => uploadedKeys.push(key),
          afterCommit: (task) => tasks.push(task),
        }),
      );
    } catch (error) {
      await this.storage.removeAllQuietly(tenantId, uploadedKeys);
      throw error;
    }
    for (const task of tasks) {
      try {
        await task();
      } catch (error) {
        this.logger.error(
          `Tarea posterior al commit falló: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return result;
  }

  /** Acción sobre un expediente: lo carga bloqueado dentro de la transacción. */
  onCase<T>(
    tenantId: string,
    processId: string,
    operation: (work: CaseWork, context: CaseContext) => Promise<T>,
  ): Promise<T> {
    return this.run(tenantId, async (work) =>
      operation(work, await loadCase(work.manager, tenantId, processId, true)),
    );
  }
}
