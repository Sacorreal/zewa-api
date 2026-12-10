import { IncidentTimeKind } from './incident-time';
import {
  describeReportSource,
  type PscIncidentInput,
  pscIncidentError,
  ReportSource,
} from './psc-incident';

const TODAY = '2026-12-10';

const input = (changes: Partial<PscIncidentInput> = {}): PscIncidentInput => ({
  occurredOn: '2026-12-01',
  time: { kind: IncidentTimeKind.Unknown, from: null, to: null },
  reportSource: ReportSource.Security,
  reportSourceOther: null,
  affectedPartyMembershipId: null,
  affectedPartyName: null,
  affectedPartyEmail: null,
  ...changes,
});

describe('datos del hecho PSC', () => {
  it('acepta un hecho coherente', () => {
    expect(pscIncidentError(input(), TODAY)).toBeNull();
    expect(pscIncidentError(input({ occurredOn: TODAY }), TODAY)).toBeNull();
  });

  it('rechaza un hecho futuro', () => {
    expect(
      pscIncidentError(input({ occurredOn: '2026-12-11' }), TODAY),
    ).toMatch(/futura/);
  });

  it('exige cuál es la otra fuente del reporte', () => {
    expect(
      pscIncidentError(input({ reportSource: ReportSource.Other }), TODAY),
    ).toMatch(/quién reportó/);
  });

  it('exige nombre y correo de la parte afectada escrita a mano', () => {
    expect(
      pscIncidentError(input({ affectedPartyName: 'Ana' }), TODAY),
    ).toMatch(/nombre y el correo/);
    expect(
      pscIncidentError(
        input({ affectedPartyName: 'Ana', affectedPartyEmail: 'ana@x.co' }),
        TODAY,
      ),
    ).toBeNull();
  });

  it('no mezcla la parte afectada del censo con la escrita a mano', () => {
    expect(
      pscIncidentError(
        input({
          affectedPartyMembershipId: 'm-1',
          affectedPartyName: 'Ana',
        }),
        TODAY,
      ),
    ).toMatch(/no ambas/);
  });

  it('redacta la fuente del reporte sin nombres', () => {
    expect(describeReportSource(ReportSource.Security, null)).toBe(
      'el personal de vigilancia',
    );
    expect(describeReportSource(ReportSource.Other, 'la Policía')).toBe(
      'la Policía',
    );
  });
});
