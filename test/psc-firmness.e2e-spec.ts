import {
  FineSanctionKind,
  FineUnit,
  MeasureExecution,
  RecidivismScope,
  RecidivismSubject,
} from '../src/modules/fine-assessment/rules/fine-rule';
import { pscRule } from '../src/modules/fine-assessment/rules/fine-rule.fixtures';
import {
  SanctionDocument,
  SanctionDocumentKind,
} from '../src/modules/sanction-cases/entities/sanction-document.entity';
import { SanctionDeadlineSweeper } from '../src/modules/sanction-cases/timer/sanction-deadline.sweeper';
import { addBusinessDays } from '../src/utils/business-days';
import { todayInColombia } from '../src/utils/colombia-date';
import {
  ACCOUNTANT,
  API,
  bearer,
  COUNCIL_EMAIL,
  INCIDENT,
  LESSEE,
  OWNER,
  PINOS,
  processBase,
  PSC,
  type PscScenario,
  createPscScenario,
} from './utils/psc-scenario';

/** Amonestación en la 1.ª ocurrencia y multa en la 2.ª; reincide la persona responsable. */
const noiseRule = pscRule({
  recidivism: {
    windowMonths: 12,
    subject: RecidivismSubject.Respondent,
    scope: RecidivismScope.SameConduct,
  },
});

/** Multa desde la primera ocurrencia (100 % de la cuota). */
const parkingRule = pscRule({
  key: 'parqueo',
  conduct: {
    name: 'Parqueo indebido',
    description: 'Vehículo en zona prohibida.',
  },
  steps: [{ fromOccurrence: 1, value: 100, unit: FineUnit.Percent }],
});

const MEASURE = 'restricción del uso del salón comunal';

/** Medida con duración (restricción de uso de una zona común no esencial). */
const petsRule = pscRule({
  key: 'mascotas',
  conduct: {
    name: 'Mascota sin correa',
    description: 'Mascota suelta en zonas comunes.',
  },
  sanctionKind: FineSanctionKind.NonPecuniary,
  base: null,
  steps: [
    {
      fromOccurrence: 1,
      measure: {
        description: MEASURE,
        execution: MeasureExecution.WithDuration,
      },
    },
  ],
});

const COUNCIL_SESSION = { minutesNumber: 'ACTA-20', sessionDate: '2026-12-01' };
const PAST = '2020-01-02';
/** Cada expediente recorre todo el trámite hasta la firmeza: estas pruebas son largas. */
const FULL_FLOW_TIMEOUT = 240_000;

interface CaseBody {
  process: { status: string };
  caseFile: {
    resolutionNumber: string | null;
    measureStartsOn: string | null;
    measureEndsOn: string | null;
    measureRecordedByName: string | null;
  };
  enforcement: string;
  timer: { nextStatus: string } | null;
  availableActions: string[];
  documents: { kind: string }[];
  history: { toStatus: string; reason: string | null }[];
}

describe('Flujo PSC: firmeza y cierre (e2e)', () => {
  let scenario: PscScenario;
  let admin: string;
  let council: string;

  const http = () => scenario.http();
  const sweeper = () => scenario.app.get(SanctionDeadlineSweeper);

  const caseOf = async (processId: string) =>
    (
      await http()
        .get(`${processBase(processId)}/case`)
        .set(bearer(admin))
        .expect(200)
    ).body as CaseBody;

  const waitStatus = async (processId: string, status: string) => {
    const deadline = Date.now() + 5_000;
    for (;;) {
      const current = await caseOf(processId);
      if (current.process.status === status) return current;
      if (Date.now() > deadline) {
        throw new Error(
          `Se esperaba ${status} y está en ${current.process.status}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  const waitMail = async (from: number, subject: string, count = 1) => {
    const deadline = Date.now() + 3_000;
    for (;;) {
      const found = scenario.email.sent
        .slice(from)
        .filter((mail) => mail.subject.includes(subject));
      if (found.length >= count) return found;
      if (Date.now() > deadline) throw new Error(`No llegó «${subject}»`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  const documentOf = (processId: string, kind: SanctionDocumentKind) =>
    scenario.dataSource
      .getRepository(SanctionDocument)
      .findOneByOrFail({ sanctionProcessId: processId, kind });

  const expire = (processId: string, ...columns: string[]) =>
    scenario.dataSource.query(
      `UPDATE "sanction_case_files" SET ${columns
        .map((column) => `"${column}" = '${PAST}'`)
        .join(', ')} WHERE "sanction_process_id" = $1`,
      [processId],
    );

  /** Registra un hecho (con su fecha), lo clasifica y cita al responsable. */
  const cited = async (
    conductKey: string,
    occurredOn = INCIDENT.occurredOn,
  ) => {
    const { body } = await http()
      .post(PSC)
      .set(bearer(admin))
      .send({ ...INCIDENT, occurredOn, propertyId: scenario.unitId })
      .expect(201);
    const processId = body.id as string;
    await scenario.uploadEvidence(processId);
    await scenario.classifyManually(processId, conductKey);
    await http()
      .post(`${PSC}/${processId}/summons`)
      .set(bearer(council))
      .expect(201);
    await waitStatus(processId, 'AWAITING_DEFENSE');
    return processId;
  };

  /**
   * Sin descargos, el Consejo impone la sanción, no hay reposición y vence el
   * plazo judicial: el expediente queda en verificación judicial.
   */
  const toJudicialInquiry = async (conductKey: string, occurredOn?: string) => {
    const processId = await cited(conductKey, occurredOn);
    await expire(processId, 'defense_deadline');
    await sweeper().sweep();
    await waitStatus(processId, 'AWAITING_RESOLUTION');
    await http()
      .post(`${processBase(processId)}/decisions/no-defense`)
      .set(bearer(council))
      .send({
        ...COUNCIL_SESSION,
        decision: 'IMPOSE',
        concept: 'La minuta de vigilancia acredita el hecho.',
      })
      .expect(200);
    await waitStatus(processId, 'APPEAL_WINDOW');
    await expire(processId, 'appeal_deadline', 'judicial_deadline');
    await sweeper().sweep();
    await waitStatus(processId, 'JUDICIAL_INQUIRY');
    return processId;
  };

  /** El Consejo informa que no hubo impugnación judicial: la sanción queda en firme. */
  const notFiled = (processId: string) =>
    http()
      .post(`${processBase(processId)}/judicial-inquiry`)
      .set(bearer(council))
      .send({ filed: false })
      .expect(200);

  beforeAll(async () => {
    scenario = await createPscScenario([noiseRule, parkingRule, petsRule]);
    ({ admin, council } = scenario);
  }, FULL_FLOW_TIMEOUT);

  afterAll(async () => {
    await scenario.app.close();
  });

  it(
    'multa PSC: orden de cargue PSC, cargue, pago y cierre',
    async () => {
      const accountant = await scenario.accountantSession();
      const processId = await toJudicialInquiry('parqueo');
      await expire(processId, 'accounting_charge_on');

      const sentBefore = scenario.email.sent.length;
      await notFiled(processId);
      const ordered = await waitStatus(processId, 'CHARGE_ORDERED');
      expect(ordered.enforcement).toBe('ACCOUNTING_CHARGE');

      const order = await documentOf(
        processId,
        SanctionDocumentKind.AccountingOrder,
      );
      expect(order.title).toBe('Orden de cargue contable — convivencia');
      expect(order.variables).toMatchObject({
        conduct: 'Parqueo indebido',
        respondentNames: 'Pedro Silva',
        ownerNames: 'Ana Gómez',
        sanctionAmount: '$ 300.000',
        sanctionAmountInWords: 'trescientos mil pesos m/cte.',
      });
      const [toAdmin] = await waitMail(sentBefore, 'orden de cargue contable');
      expect(toAdmin.to).toEqual([PINOS.administratorEmail]);
      const [toAccountant] = await waitMail(
        sentBefore,
        'cargue contable pendiente',
      );
      expect(toAccountant.to).toEqual([ACCOUNTANT.email]);

      await http()
        .post(`${processBase(processId)}/accounting/charge`)
        .set(bearer(admin))
        .expect(200);
      await http()
        .post(`${processBase(processId)}/accounting/pending-payment`)
        .set(bearer(accountant))
        .expect(200);
      await http()
        .post(`${processBase(processId)}/accounting/paid`)
        .set(bearer(accountant))
        .send({ accountingVoucher: 'RC-2001' })
        .expect(200);
      const paid = await caseOf(processId);
      expect(paid.process.status).toBe('PAID');
      expect(paid.documents.map(({ kind }) => kind)).toContain('CLOSURE_PAID');
    },
    FULL_FLOW_TIMEOUT,
  );

  it(
    'CA-18: la amonestación se cierra al quedar en firme y cuenta como antecedente del responsable',
    async () => {
      const processId = await toJudicialInquiry('ruido');
      // Su fecha de cargue no aplica: la medida inmediata no se carga (CA-07).
      await expire(processId, 'accounting_charge_on');

      const sentBefore = scenario.email.sent.length;
      await notFiled(processId);
      const closed = await waitStatus(processId, 'MEASURE_FULFILLED');
      expect(closed.enforcement).toBe('MEASURE_IMMEDIATE');
      expect(closed.history.map(({ toStatus }) => toStatus).slice(-2)).toEqual([
        'FIRM',
        'MEASURE_FULFILLED',
      ]);
      const kinds = closed.documents.map(({ kind }) => kind);
      expect(kinds).toContain('CLOSURE_MEASURE_FULFILLED');
      expect(kinds).not.toContain('ACCOUNTING_ORDER');

      const closure = await documentOf(
        processId,
        SanctionDocumentKind.ClosureMeasureFulfilled,
      );
      expect(closure.variables).toMatchObject({
        nonPecuniaryMeasure: 'amonestación escrita',
        respondentNames: 'Pedro Silva',
        resolutionNumber: closed.caseFile.resolutionNumber,
        measureFulfillment: expect.stringContaining('quedó en firme'),
      });

      const notices = await waitMail(
        sentBefore,
        'Auto de cierre por cumplimiento de la medida',
        2,
      );
      const recipients = notices.flatMap(({ to }) => to);
      expect(recipients).toEqual(
        expect.arrayContaining([LESSEE.email, OWNER.email]),
      );
      const staff = await waitMail(
        sentBefore,
        'cierre por cumplimiento de la medida',
        4,
      );
      expect(staff.flatMap(({ to }) => to)).toEqual(
        expect.arrayContaining([COUNCIL_EMAIL, PINOS.administratorEmail]),
      );

      // Segunda ocurrencia del mismo arrendatario: escalón pecuniario con el antecedente.
      const later = addBusinessDays(INCIDENT.occurredOn, 3);
      const { body: next } = await http()
        .post(PSC)
        .set(bearer(admin))
        .send({ ...INCIDENT, occurredOn: later, propertyId: scenario.unitId })
        .expect(201);
      await scenario.classifyManually(next.id as string, 'ruido');
      const { body: preview } = await http()
        .get(`${PSC}/${next.id as string}/summons/preview`)
        .set(bearer(admin))
        .expect(200);
      expect(preview.calculation).toMatchObject({
        kind: 'ASSESSED',
        breakdown: {
          occurrence: 2,
          amount: 300_000,
          precedents: [expect.objectContaining({ processId })],
        },
      });
    },
    FULL_FLOW_TIMEOUT,
  );

  describe('medida con duración', () => {
    let processId: string;

    beforeAll(async () => {
      processId = await toJudicialInquiry('mascotas');
    }, FULL_FLOW_TIMEOUT);

    it('al quedar en firme espera las fechas y avisa a la administración', async () => {
      const sentBefore = scenario.email.sent.length;
      await notFiled(processId);
      const firm = await waitStatus(processId, 'FIRM');
      expect(firm.enforcement).toBe('MEASURE_WITH_DURATION');
      expect(firm.timer).toBeNull();
      expect(firm.availableActions).toContain('MEASURE_APPLICATION_RECORDED');
      const [notice] = await waitMail(
        sentBefore,
        'Registrar la aplicación de la medida',
      );
      expect(notice.to).toEqual([PINOS.administratorEmail]);
      expect(notice.text).toContain(MEASURE);
    });

    it('solo la administración registra la medida, con fechas válidas', async () => {
      const today = todayInColombia();
      await http()
        .post(`${processBase(processId)}/measure-application`)
        .set(bearer(council))
        .send({ startsOn: today, endsOn: today })
        .expect(403);
      await http()
        .post(`${processBase(processId)}/measure-application`)
        .set(bearer(admin))
        .send({ startsOn: today, endsOn: PAST })
        .expect(400);
      await http()
        .post(`${processBase(processId)}/measure-application`)
        .set(bearer(admin))
        .send({ startsOn: 'mañana', endsOn: today })
        .expect(400);
    });

    it('registrada, se comunica al sancionado con copia al propietario y queda en aplicación', async () => {
      const startsOn = todayInColombia();
      const endsOn = addBusinessDays(startsOn, 10);
      const sentBefore = scenario.email.sent.length;
      await http()
        .post(`${processBase(processId)}/measure-application`)
        .set(bearer(admin))
        .send({ startsOn, endsOn })
        .expect(200);
      const applied = await caseOf(processId);
      expect(applied.process.status).toBe('MEASURE_IN_PROGRESS');
      expect(applied.caseFile).toMatchObject({
        measureStartsOn: startsOn,
        measureEndsOn: endsOn,
        measureRecordedByName: expect.any(String),
      });
      expect(applied.timer).toMatchObject({
        nextStatus: 'MEASURE_FULFILLED',
      });
      expect(applied.history.at(-1)?.reason).toContain('Medida aplicada del');

      const [notice] = await waitMail(
        sentBefore,
        'NOTIFICACIÓN – Aplicación de la medida',
      );
      expect(notice.to).toEqual([LESSEE.email]);
      expect(notice.text).toContain(MEASURE);
      const [copy] = await waitMail(
        sentBefore,
        'COPIA INFORMATIVA – Aplicación de la medida',
      );
      expect(copy.to).toEqual([OWNER.email]);

      await http()
        .post(`${processBase(processId)}/measure-application`)
        .set(bearer(admin))
        .send({ startsOn, endsOn })
        .expect(409);
      await expect(
        scenario.dataSource.query(
          `UPDATE "sanction_case_files" SET "measure_ends_on" = $2 WHERE "sanction_process_id" = $1`,
          [processId, addBusinessDays(endsOn, 5)],
        ),
      ).rejects.toThrow('Las fechas de la medida ya registradas no cambian');
    });

    it('el temporizador la cierra al día siguiente de su fecha de fin', async () => {
      const { caseFile } = await caseOf(processId);
      const endsOn = caseFile.measureEndsOn!;
      await sweeper().sweep(new Date(`${endsOn}T12:00:00-05:00`));
      expect((await caseOf(processId)).process.status).toBe(
        'MEASURE_IN_PROGRESS',
      );

      const sentBefore = scenario.email.sent.length;
      const dayAfter = new Date(`${endsOn}T12:00:00-05:00`);
      dayAfter.setUTCDate(dayAfter.getUTCDate() + 1);
      await sweeper().sweep(dayAfter);
      const closed = await waitStatus(processId, 'MEASURE_FULFILLED');
      const closure = await documentOf(
        processId,
        SanctionDocumentKind.ClosureMeasureFulfilled,
      );
      expect(closure.variables.measureFulfillment).toContain(
        'se aplicó desde el',
      );
      expect(closed.documents.map(({ kind }) => kind)).not.toContain(
        'ACCOUNTING_ORDER',
      );
      await waitMail(
        sentBefore,
        'Auto de cierre por cumplimiento de la medida',
      );
    });

    it('la unidad muestra su historial sancionatorio', async () => {
      const { body } = await http()
        .get(`${API}/tenant/sanction-processes?propertyId=${scenario.unitId}`)
        .set(bearer(admin))
        .expect(200);
      const statuses = (body.items as { status: string }[]).map(
        ({ status }) => status,
      );
      expect(statuses).toEqual(
        expect.arrayContaining(['PAID', 'MEASURE_FULFILLED']),
      );
    });
  });
});
