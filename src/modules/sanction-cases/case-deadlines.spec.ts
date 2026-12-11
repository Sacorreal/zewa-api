import { SanctionProcessStatus as S } from '../sanction-processes/entities/sanction-process.entity';
import {
  caseTimer,
  councilAppealDeadline,
  defenseDeadlines,
  isStageDue,
  judicialDeadlines,
  resolutionDeadlines,
} from './case-deadlines';
import { formatResolutionNumber } from './resolution-number';
import { SanctionEnforcement } from './sanction-enforcement';

const CHARGE = SanctionEnforcement.AccountingCharge;

const terms = {
  defenseTermDays: 15,
  appealTermDays: 5,
  councilResponseDays: 15,
};

const noDates = {
  defenseDeadline: null,
  councilDefenseResponseDeadline: null,
  appealDeadline: null,
  councilResponseDeadline: null,
  judicialDeadline: null,
  accountingChargeOn: null,
  measureEndsOn: null,
};

describe('plazos del expediente', () => {
  it('descargos: 15 hábiles desde la notificación y 15 más para el Consejo', () => {
    expect(defenseDeadlines('2026-03-06', terms)).toEqual({
      summonsNotifiedOn: '2026-03-06',
      defenseDeadline: '2026-03-30',
      councilDefenseResponseDeadline: '2026-04-22',
    });
  });

  it('resolución: reposición, mes judicial y cargue al día hábil siguiente', () => {
    expect(resolutionDeadlines('2026-05-08', terms)).toEqual({
      resolutionNotifiedOn: '2026-05-08',
      appealDeadline: '2026-05-15',
      judicialDeadline: '2026-06-09',
      accountingChargeOn: '2026-06-10',
    });
  });

  it('el Consejo responde la reposición en su término, desde el recurso', () => {
    // 18 de mayo y 8 de junio son festivos.
    expect(councilAppealDeadline('2026-05-15', terms)).toBe('2026-06-09');
  });

  it('con reposición, el mes judicial corre desde la notificación de la respuesta del Consejo', () => {
    expect(judicialDeadlines('2026-06-05')).toEqual({
      judicialDeadline: '2026-07-06',
      accountingChargeOn: '2026-07-07',
    });
  });

  it('el temporizador cuenta los días hábiles que faltan', () => {
    const timer = caseTimer(
      S.AwaitingDefense,
      { ...noDates, defenseDeadline: '2026-03-30' },
      CHARGE,
      '2026-03-26',
    );
    expect(timer).toMatchObject({
      deadline: '2026-03-30',
      businessDaysLeft: 2,
      nextStatus: S.AwaitingResolution,
    });
    expect(
      caseTimer(S.JudicialSuspended, noDates, CHARGE, '2026-03-26'),
    ).toBeNull();
  });

  it('un plazo vence al terminar su día; el cargue ocurre el mismo día', () => {
    const dates = { ...noDates, defenseDeadline: '2026-03-30' };
    expect(isStageDue(S.AwaitingDefense, dates, CHARGE, '2026-03-30')).toBe(
      false,
    );
    expect(isStageDue(S.AwaitingDefense, dates, CHARGE, '2026-03-31')).toBe(
      true,
    );
    const firm = { ...noDates, accountingChargeOn: '2026-06-10' };
    expect(isStageDue(S.Firm, firm, CHARGE, '2026-06-10')).toBe(true);
    expect(isStageDue(S.Firm, firm, CHARGE, '2026-06-09')).toBe(false);
  });

  it('en firme, la medida inmediata se cierra de una vez y la medida con duración espera sus fechas', () => {
    const firm = {
      ...noDates,
      judicialDeadline: '2026-06-09',
      accountingChargeOn: '2026-06-10',
    };
    expect(
      isStageDue(
        S.Firm,
        firm,
        SanctionEnforcement.MeasureImmediate,
        '2026-06-12',
      ),
    ).toBe(true);
    expect(
      caseTimer(
        S.Firm,
        firm,
        SanctionEnforcement.MeasureImmediate,
        '2026-06-12',
      ),
    ).toMatchObject({ nextStatus: S.MeasureFulfilled });
    expect(
      isStageDue(
        S.Firm,
        firm,
        SanctionEnforcement.MeasureWithDuration,
        '2026-12-31',
      ),
    ).toBe(false);
    expect(
      caseTimer(
        S.Firm,
        firm,
        SanctionEnforcement.MeasureWithDuration,
        '2026-06-12',
      ),
    ).toBeNull();
  });

  it('la medida con duración se cierra al día siguiente de su fecha de fin', () => {
    const dates = { ...noDates, measureEndsOn: '2026-07-15' };
    const kind = SanctionEnforcement.MeasureWithDuration;
    expect(isStageDue(S.MeasureInProgress, dates, kind, '2026-07-15')).toBe(
      false,
    );
    expect(isStageDue(S.MeasureInProgress, dates, kind, '2026-07-16')).toBe(
      true,
    );
    expect(
      caseTimer(S.MeasureInProgress, dates, kind, '2026-07-14'),
    ).toMatchObject({ deadline: '2026-07-15', nextStatus: S.MeasureFulfilled });
  });

  it('numera las resoluciones por año', () => {
    expect(formatResolutionNumber(2026, 7)).toBe('RES-2026-007');
    expect(formatResolutionNumber(2026, 1234)).toBe('RES-2026-1234');
  });
});
