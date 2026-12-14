import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { todayInColombia } from '../../../utils/colombia-date';
import { SanctionProcessStatus } from '../../sanction-processes/entities/sanction-process.entity';
import type { SweepResult } from '../../sanction-cases/timer/sanction-deadline.sweeper';
import { PscConciliationService } from './psc-conciliation.service';

interface DueConciliation {
  tenant_id: string;
  sanction_process_id: string;
}

/**
 * Temporizador de la conciliación previa: cada 10 minutos agota la etapa de
 * los expedientes cuya [FECHA LIMITE CONCILIACION] pasó sin resultado
 * (vuelven a CLASIFICADO). Cada expediente va en su propia transacción.
 */
@Injectable()
export class PscConciliationSweeper {
  private readonly logger = new Logger(PscConciliationSweeper.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly conciliations: PscConciliationService,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES, {
    name: 'psc-conciliation-deadlines',
    timeZone: 'America/Bogota',
    waitForCompletion: true,
  })
  async tick(): Promise<void> {
    const result = await this.sweep();
    if (result.advanced || result.failed) {
      this.logger.log(
        `Conciliaciones: ${result.advanced} vencidas, ${result.failed} con error.`,
      );
    }
  }

  async sweep(now: Date = new Date()): Promise<SweepResult> {
    const today = todayInColombia(now);
    const due = await this.dataSource.query<DueConciliation[]>(
      `SELECT c."tenant_id", c."sanction_process_id"
       FROM "psc_conciliations" c
       JOIN "sanction_processes" p ON p."id" = c."sanction_process_id"
       WHERE p."status" = $1 AND c."outcome" IS NULL AND c."deadline" < $2`,
      [SanctionProcessStatus.InConciliation, today],
    );
    const result: SweepResult = {
      reviewed: due.length,
      advanced: 0,
      failed: 0,
    };
    for (const item of due) {
      try {
        const expired = await this.conciliations.expireIfDue(
          item.tenant_id,
          item.sanction_process_id,
          today,
        );
        if (expired) result.advanced += 1;
      } catch (error) {
        result.failed += 1;
        this.logger.error(
          `Conciliación del expediente ${item.sanction_process_id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return result;
  }
}
