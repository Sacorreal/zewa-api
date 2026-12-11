import { SanctionProcessStatus as S } from './entities/sanction-process.entity';
import {
  assertTransition,
  availableActions,
  FIRM_STATUSES,
  SanctionProcessAction as A,
  TERMINAL_STATUSES,
} from './sanction-process-transitions';

describe('transiciones del registro PSC', () => {
  it('el Consejo confirma la clasificación (CLASIFICADO) o descarta el proceso (ANULADO)', () => {
    expect(assertTransition(A.ClassificationConfirmed, S.Registered)).toBe(
      S.Classified,
    );
    expect(assertTransition(A.CaseDiscarded, S.Registered)).toBe(S.Voided);
    expect(availableActions(S.Registered)).toEqual(
      expect.arrayContaining([
        A.CaseVoided,
        A.ClassificationConfirmed,
        A.CaseDiscarded,
      ]),
    );
  });

  it('un proceso clasificado ya no se anula ni se vuelve a clasificar', () => {
    expect(() => assertTransition(A.CaseVoided, S.Classified)).toThrow();
    expect(() =>
      assertTransition(A.ClassificationConfirmed, S.Classified),
    ).toThrow();
  });
});

describe('escritos radicados en físico y no imposición sin descargos', () => {
  it('los descargos físicos se registran en el plazo o ya vencido, mientras el Consejo no decida', () => {
    expect(assertTransition(A.DefenseFiledPhysically, S.AwaitingDefense)).toBe(
      S.DefenseReview,
    );
    expect(
      assertTransition(A.DefenseFiledPhysically, S.AwaitingResolution),
    ).toBe(S.DefenseReview);
    expect(() =>
      assertTransition(A.DefenseFiledPhysically, S.ResolutionNotification),
    ).toThrow();
  });

  it('el recurso físico se registra en el plazo de reposición o ya en el plazo judicial', () => {
    expect(assertTransition(A.AppealFiledPhysically, S.AppealWindow)).toBe(
      S.AppealReview,
    );
    expect(assertTransition(A.AppealFiledPhysically, S.JudicialWindow)).toBe(
      S.AppealReview,
    );
    expect(() =>
      assertTransition(A.AppealFiledPhysically, S.JudicialInquiry),
    ).toThrow();
  });

  it('sin descargos el Consejo puede no imponer la sanción', () => {
    expect(assertTransition(A.SanctionNotImposed, S.AwaitingResolution)).toBe(
      S.Revoked,
    );
  });
});

describe('firmeza y cierre de las medidas (paso 5.7)', () => {
  it('la administración registra la medida con duración en firme', () => {
    expect(assertTransition(A.MeasureApplicationRecorded, S.Firm)).toBe(
      S.MeasureInProgress,
    );
    expect(availableActions(S.Firm)).toContain(A.MeasureApplicationRecorded);
    expect(() =>
      assertTransition(A.MeasureApplicationRecorded, S.ChargeOrdered),
    ).toThrow();
  });

  it('el sistema cierra la medida en firme o al terminar su duración', () => {
    expect(assertTransition(A.MeasureFulfilled, S.Firm)).toBe(
      S.MeasureFulfilled,
    );
    expect(assertTransition(A.MeasureFulfilled, S.MeasureInProgress)).toBe(
      S.MeasureFulfilled,
    );
    expect(availableActions(S.MeasureInProgress)).toEqual([]);
  });

  it('la medida en aplicación y la cumplida cuentan como antecedentes; la terminal no cambia', () => {
    expect(FIRM_STATUSES).toEqual(
      expect.arrayContaining([S.MeasureInProgress, S.MeasureFulfilled]),
    );
    expect(FIRM_STATUSES).not.toContain(S.JudicialSuspended);
    expect(TERMINAL_STATUSES).toContain(S.MeasureFulfilled);
  });
});
