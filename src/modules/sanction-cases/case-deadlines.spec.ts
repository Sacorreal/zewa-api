import { SanctionProcessStatus as S } from '../sanction-processes/entities/sanction-process.entity';
import {
  caseTimer,
  councilAppealDeadline,
  defenseDeadlines,
  isStageDue,
  resolutionDeadlines,
} from './case-deadlines';
import { formatResolutionNumber } from './resolution-number';

const terms = {
  defenseTermDays: 15,
  appealTermDays: 5,
  councilResponseDays: 15,
  judicialMarginDays: 5,
};

const noDates = {
  defenseDeadline: null,
  councilDefenseResponseDeadline: null,
  appealDeadline: null,
  councilResponseDeadline: null,
  judicialDeadline: null,
  accountingChargeOn: null,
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

  it('el Consejo responde la reposición sin acercarse al vencimiento judicial', () => {
    // Recurso el último día: el tope por margen (con el festivo del 8 de
    // junio) es anterior al término.
    expect(councilAppealDeadline('2026-05-15', '2026-06-09', terms)).toBe(
      '2026-06-01',
    );
    // Con un término corto, manda el término.
    expect(
      councilAppealDeadline('2026-05-15', '2026-06-09', {
        ...terms,
        councilResponseDays: 3,
      }),
    ).toBe('2026-05-21');
  });

  it('el temporizador cuenta los días hábiles que faltan', () => {
    const timer = caseTimer(
      S.AwaitingDefense,
      { ...noDates, defenseDeadline: '2026-03-30' },
      '2026-03-26',
    );
    expect(timer).toMatchObject({
      deadline: '2026-03-30',
      businessDaysLeft: 2,
      nextStatus: S.AwaitingResolution,
    });
    expect(caseTimer(S.JudicialSuspended, noDates, '2026-03-26')).toBeNull();
  });

  it('un plazo vence al terminar su día; el cargue ocurre el mismo día', () => {
    const dates = { ...noDates, defenseDeadline: '2026-03-30' };
    expect(isStageDue(S.AwaitingDefense, dates, '2026-03-30')).toBe(false);
    expect(isStageDue(S.AwaitingDefense, dates, '2026-03-31')).toBe(true);
    const firm = { ...noDates, accountingChargeOn: '2026-06-10' };
    expect(isStageDue(S.Firm, firm, '2026-06-10')).toBe(true);
    expect(isStageDue(S.Firm, firm, '2026-06-09')).toBe(false);
  });

  it('numera las resoluciones por año', () => {
    expect(formatResolutionNumber(2026, 7)).toBe('RES-2026-007');
    expect(formatResolutionNumber(2026, 1234)).toBe('RES-2026-1234');
  });
});
