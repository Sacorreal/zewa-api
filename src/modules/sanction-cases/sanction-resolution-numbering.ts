import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { formatResolutionNumber } from './resolution-number';

/**
 * Consecutivo de resoluciones por conjunto y año (IPA y PSC comparten la
 * numeración). Upsert atómico: dos resoluciones nunca reciben el mismo número.
 */
@Injectable()
export class SanctionResolutionNumbering {
  async next(
    manager: EntityManager,
    tenantId: string,
    year: number,
  ): Promise<string> {
    const [row] = await manager.query<{ last_number: number }[]>(
      `INSERT INTO "sanction_resolution_sequences" ("tenant_id", "year", "last_number")
       VALUES ($1, $2, 1)
       ON CONFLICT ("tenant_id", "year")
       DO UPDATE SET "last_number" = "sanction_resolution_sequences"."last_number" + 1
       RETURNING "last_number"`,
      [tenantId, year],
    );
    return formatResolutionNumber(year, row.last_number);
  }
}
