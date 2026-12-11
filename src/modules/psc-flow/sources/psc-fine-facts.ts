import type { EntityManager } from 'typeorm';
import { FineAssessment } from '../../fine-assessment/entities/fine-assessment.entity';
import type { FinePrecedent } from '../../fine-assessment/rules/fine-calculator';
import type { CaseOwner } from '../../sanction-cases/entities/sanction-case-file.entity';
import type { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { FIRM_STATUSES } from '../../sanction-processes/sanction-process-transitions';
import { PscIncident } from '../entities/psc-incident.entity';

/** Tope de eslabones de la cadena de multas sucesivas (evita ciclos). */
const MAX_SUCCESSIVE_LINKS = 20;

interface PrecedentRow {
  id: string;
  code: string;
  type: SanctionProcessType;
  property_id: string;
  owners: CaseOwner[];
  respondents: CaseOwner[];
  occurred_on: string;
  conduct_key: string | null;
}

/**
 * Sanciones en firme del conjunto (IPA y PSC) anteriores a la fecha del
 * hecho. La regla de cada conducta decide cuáles cuentan (unidad, propietario
 * o responsable). Propietarios y responsables son los fijados en el
 * expediente al citar (en PSC, los arrendatarios si la unidad estaba arrendada).
 */
export async function firmPrecedentsOf(
  manager: EntityManager,
  tenantId: string,
  processId: string,
  occurredOn: string,
): Promise<FinePrecedent[]> {
  const rows: PrecedentRow[] = await manager.query(
    `SELECT p.id, p.code, p.type, p.property_id, f.owners, f.respondents,
            to_char(COALESCE(i.occurred_on, f.assembly_date), 'YYYY-MM-DD') AS occurred_on,
            c.conduct_key
       FROM sanction_processes p
       JOIN sanction_case_files f ON f.sanction_process_id = p.id
       LEFT JOIN psc_incidents i ON i.sanction_process_id = p.id
       LEFT JOIN fine_classification_confirmations c ON c.sanction_process_id = p.id
      WHERE p.tenant_id = $1
        AND p.id <> $2
        AND p.status::text = ANY($3)
        AND COALESCE(i.occurred_on, f.assembly_date) < $4
      ORDER BY occurred_on`,
    [tenantId, processId, FIRM_STATUSES, occurredOn],
  );
  const idsOf = (people: CaseOwner[]) =>
    people.map(({ membershipId }) => membershipId);
  return rows.map((row) => ({
    processId: row.id,
    code: row.code,
    type: row.type,
    conductKey: row.conduct_key,
    occurredOn: row.occurred_on,
    propertyId: row.property_id,
    ownerIds: idsOf(row.owners),
    respondentIds: idsOf(row.respondents),
  }));
}

/** Valores fijados de la cadena de expedientes vinculados como multa sucesiva. */
export async function successiveAmountsOf(
  manager: EntityManager,
  tenantId: string,
  previousProcessId: string | null,
): Promise<number[]> {
  const amounts: number[] = [];
  const visited = new Set<string>();
  let current = previousProcessId;
  while (
    current &&
    !visited.has(current) &&
    visited.size < MAX_SUCCESSIVE_LINKS
  ) {
    visited.add(current);
    const assessment = await manager
      .getRepository(FineAssessment)
      .findOneBy({ tenantId, sanctionProcessId: current });
    const incident = await manager
      .getRepository(PscIncident)
      .findOneBy({ tenantId, sanctionProcessId: current });
    if (assessment?.amount) amounts.push(assessment.amount);
    current = incident?.previousProcessId ?? null;
  }
  return amounts;
}
