import { CouncilMinutesNumbering } from '../src/modules/council-sessions/council-minutes-numbering';
import { colombiaYearOf } from '../src/utils/colombia-date';
import {
  API,
  bearer,
  createPscScenario,
  type PscScenario,
} from './utils/psc-scenario';

const NUMBERING = `${API}/tenant/council-sessions/numbering`;
const SETUP_TIMEOUT = 60_000;

describe('Sesiones del Consejo: consecutivo de actas (e2e)', () => {
  let scenario: PscScenario;
  let numbering: CouncilMinutesNumbering;
  const year = colombiaYearOf();

  beforeAll(async () => {
    scenario = await createPscScenario([]);
    numbering = scenario.app.get(CouncilMinutesNumbering);
  }, SETUP_TIMEOUT);

  afterAll(async () => {
    await scenario.app.close();
  });

  const nextNumber = (tenantId: string, forYear: number) =>
    scenario.dataSource.transaction((manager) =>
      numbering.next(manager, tenantId, forYear),
    );

  it('CA-01: sin configuración, la primera acta del año es la 001', async () => {
    const { body } = await scenario
      .http()
      .get(NUMBERING)
      .set(bearer(scenario.council))
      .expect(200);
    expect(body).toEqual({
      year,
      lastNumber: 0,
      nextNumber: 1,
      nextCode: `ACTA-CA-${year}-001`,
    });
  });

  it('el administrador consulta el consecutivo pero no lo configura', async () => {
    await scenario
      .http()
      .get(NUMBERING)
      .set(bearer(scenario.admin))
      .expect(200);
    const { body } = await scenario
      .http()
      .put(NUMBERING)
      .set(bearer(scenario.admin))
      .send({ nextNumber: 5 })
      .expect(403);
    expect(body.code).toBe('CAPABILITY_DENIED');
  });

  it('rechaza un próximo número que no sea un entero positivo', async () => {
    for (const nextNumber of [0, -3, 1.5, 'quince']) {
      await scenario
        .http()
        .put(NUMBERING)
        .set(bearer(scenario.council))
        .send({ nextNumber })
        .expect(400);
    }
  });

  it('CA-02: configurar el próximo número a 15 hace que la siguiente acta sea la 015', async () => {
    const { body } = await scenario
      .http()
      .put(NUMBERING)
      .set(bearer(scenario.council))
      .send({ nextNumber: 15 })
      .expect(200);
    expect(body).toMatchObject({
      year,
      lastNumber: 14,
      nextNumber: 15,
      nextCode: `ACTA-CA-${year}-015`,
    });

    expect(await nextNumber(scenario.tenantId, year)).toBe(15);

    const audit = await scenario.dataSource.query<{ new_values: unknown }[]>(
      `SELECT "new_values" FROM "audit_logs" WHERE "action" = 'COUNCIL_MINUTES_NUMBERING_CONFIGURED' AND "tenant_id" = $1`,
      [scenario.tenantId],
    );
    expect(audit).toHaveLength(1);
    expect(audit[0].new_values).toEqual({ year, nextNumber: 15 });
  });

  it('CA-02: configurar un número menor o igual al último asignado responde 409', async () => {
    for (const nextNumber of [15, 3]) {
      await scenario
        .http()
        .put(NUMBERING)
        .set(bearer(scenario.council))
        .send({ nextNumber })
        .expect(409);
    }
    await scenario
      .http()
      .put(NUMBERING)
      .set(bearer(scenario.council))
      .send({ nextNumber: 16 })
      .expect(200);
  });

  it('CA-03: el consecutivo se reinicia en 1 al cambiar de año', async () => {
    expect(await nextNumber(scenario.tenantId, year + 1)).toBe(1);
    expect(await nextNumber(scenario.tenantId, year + 1)).toBe(2);
    expect(await nextNumber(scenario.tenantId, year)).toBe(16);
  });

  it('asigna números distintos a solicitudes concurrentes', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 5 }, () => nextNumber(scenario.tenantId, year + 2)),
    );
    expect([...numbers].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5]);
  });

  it('cada conjunto lleva su propio consecutivo', async () => {
    const { body } = await scenario
      .http()
      .get(NUMBERING)
      .set(bearer(scenario.otherAdmin))
      .expect(200);
    expect(body.nextNumber).toBe(1);
  });
});
