import {
  conciliationDeadlineOf,
  conciliationPartiesOf,
  ConciliationOutcome,
  hearingError,
  isConciliationDue,
  numberedCommitments,
  outcomeError,
} from './conciliation-rules';

describe('plazo de la conciliación', () => {
  it('corre en días hábiles desde la entrada en la etapa', () => {
    // Viernes 4 de dic. de 2026 + 3 hábiles: lun 7, mié 9 (8 es festivo), jue 10.
    expect(conciliationDeadlineOf('2026-12-04', 3)).toBe('2026-12-10');
  });

  it('vence el día siguiente a la fecha límite', () => {
    expect(isConciliationDue('2026-12-10', '2026-12-10')).toBe(false);
    expect(isConciliationDue('2026-12-10', '2026-12-11')).toBe(true);
  });
});

describe('programación de la audiencia', () => {
  const context = {
    today: '2026-12-04',
    deadline: '2026-12-18',
    schedulings: 0,
  };
  const hearing = { date: '2026-12-10', time: '18:00', place: 'Salón comunal' };

  it('acepta una audiencia entre hoy y la fecha límite', () => {
    expect(hearingError(hearing, context)).toBeNull();
    expect(
      hearingError({ ...hearing, date: '2026-12-04' }, context),
    ).toBeNull();
  });

  it('rechaza fechas pasadas o desde la fecha límite', () => {
    expect(hearingError({ ...hearing, date: '2026-12-03' }, context)).toMatch(
      /anterior a hoy/,
    );
    expect(hearingError({ ...hearing, date: '2026-12-18' }, context)).toMatch(
      /fecha límite/,
    );
  });

  it('exige hora y lugar', () => {
    expect(hearingError({ ...hearing, time: '6 pm' }, context)).toMatch(/hora/);
    expect(hearingError({ ...hearing, place: '  ' }, context)).toMatch(/lugar/);
  });

  it('admite una sola reprogramación', () => {
    expect(hearingError(hearing, { ...context, schedulings: 1 })).toBeNull();
    expect(hearingError(hearing, { ...context, schedulings: 2 })).toMatch(
      /reprogram/,
    );
  });
});

describe('resultado de la conciliación', () => {
  const record = 'b5a1f1c4-0000-4000-8000-000000000001';

  it('exige el acta o el escrito de renuncia', () => {
    expect(
      outcomeError(
        {
          outcome: ConciliationOutcome.NoShow,
          recordAttachmentId: null,
          commitments: [],
        },
        true,
      ),
    ).toMatch(/acta/);
    expect(
      outcomeError(
        {
          outcome: ConciliationOutcome.Waived,
          recordAttachmentId: null,
          commitments: [],
        },
        false,
      ),
    ).toMatch(/escrito de renuncia/);
  });

  it('el acuerdo lleva compromisos y solo él', () => {
    expect(
      outcomeError(
        {
          outcome: ConciliationOutcome.Agreement,
          recordAttachmentId: record,
          commitments: [' '],
        },
        true,
      ),
    ).toMatch(/compromisos/);
    expect(
      outcomeError(
        {
          outcome: ConciliationOutcome.NoAgreement,
          recordAttachmentId: record,
          commitments: ['x'],
        },
        true,
      ),
    ).toMatch(/Solo un acuerdo/);
    expect(
      outcomeError(
        {
          outcome: ConciliationOutcome.Agreement,
          recordAttachmentId: record,
          commitments: ['Bajar el volumen'],
        },
        true,
      ),
    ).toBeNull();
  });

  it('sin audiencia programada solo admite la renuncia escrita', () => {
    expect(
      outcomeError(
        {
          outcome: ConciliationOutcome.NoAgreement,
          recordAttachmentId: record,
          commitments: [],
        },
        false,
      ),
    ).toMatch(/Programa la audiencia/);
    expect(
      outcomeError(
        {
          outcome: ConciliationOutcome.Waived,
          recordAttachmentId: record,
          commitments: [],
        },
        false,
      ),
    ).toBeNull();
  });

  it('numera los compromisos', () => {
    expect(numberedCommitments(['Uno', 'Dos'])).toBe('1. Uno\n2. Dos');
  });
});

describe('[PARTES CONCILIACION] (CA-21)', () => {
  const base = {
    respondents: 'Luis Mora',
    respondentCapacity: 'arrendatario',
    unitLocation: 'Torre 3 - Apartamento 101',
    tenantName: 'Conjunto Los Robles',
  };

  it('con parte afectada, ella es la contraparte', () => {
    expect(
      conciliationPartiesOf({ ...base, affectedPartyName: 'Marta Díaz' }),
    ).toBe(
      'Luis Mora (arrendatario de la unidad Torre 3 - Apartamento 101) y Marta Díaz, parte afectada',
    );
  });

  it('sin parte afectada, la contraparte es la comunidad', () => {
    expect(conciliationPartiesOf({ ...base, affectedPartyName: null })).toBe(
      'Luis Mora (arrendatario de la unidad Torre 3 - Apartamento 101) y la comunidad del Conjunto Los Robles, representada por el Comité de Convivencia',
    );
  });
});
