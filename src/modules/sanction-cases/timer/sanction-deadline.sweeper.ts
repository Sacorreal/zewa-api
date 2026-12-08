import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';
import { todayInColombia } from '../../../utils/colombia-date';
import { TIMED_STATUSES } from '../case-deadlines';
import { CaseUnitOfWork } from '../case-unit-of-work';
import { loadCase } from '../flow/case-context';
import { CaseTimerRunner } from './case-timer-runner';

interface TimedCase {
  tenant_id: string;
  sanction_process_id: string;
}

export interface SweepResult {
  reviewed: number;
  advanced: number;
  failed: number;
}

/**
 * Temporizador del expediente: cada 10 minutos revisa los procesos con plazo
 * y ejecuta lo que corresponda al vencer. Cada expediente va en su propia
 * transacción (un fallo no detiene los demás) y es idempotente. En
 * `JUDICIAL_SUSPENDED` y en los estados terminales no corre nada.
 */
@Injectable()
export class SanctionDeadlineSweeper {
  private readonly logger = new Logger(SanctionDeadlineSweeper.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly unitOfWork: CaseUnitOfWork,
    private readonly runner: CaseTimerRunner,
  ) {}

  @Cron(CronExpression.EVERY_10_MINUTES, {
    name: 'sanction-deadlines',
    timeZone: 'America/Bogota',
    waitForCompletion: true,
  })
  async tick(): Promise<void> {
    const result = await this.sweep();
    if (result.advanced || result.failed) {
      this.logger.log(
        `Temporizador: ${result.advanced} expedientes avanzaron, ${result.failed} con error.`,
      );
    }
  }

  async sweep(now: Date = new Date()): Promise<SweepResult> {
    const today = todayInColombia(now);
    const cases = await this.dataSource.query<TimedCase[]>(
      `SELECT f."tenant_id", f."sanction_process_id"
       FROM "sanction_case_files" f
       JOIN "sanction_processes" p ON p."id" = f."sanction_process_id"
       WHERE p."status" = ANY($1::sanction_process_status[])`,
      [TIMED_STATUSES],
    );
    const result: SweepResult = {
      reviewed: cases.length,
      advanced: 0,
      failed: 0,
    };
    for (const timed of cases) {
      try {
        const advanced = await this.unitOfWork.run(
          timed.tenant_id,
          async (work) =>
            this.runner.advance(
              work,
              await loadCase(
                work.manager,
                timed.tenant_id,
                timed.sanction_process_id,
                true,
              ),
              today,
            ),
        );
        if (advanced) result.advanced += 1;
      } catch (error) {
        result.failed += 1;
        this.logger.error(
          `Temporizador del expediente ${timed.sanction_process_id}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return result;
  }
}
