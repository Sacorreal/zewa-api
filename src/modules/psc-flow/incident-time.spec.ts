import {
  describeIncidentTime,
  formatClockTime,
  incidentTimeError,
  IncidentTimeKind,
} from './incident-time';

describe('hora del hecho', () => {
  it('redacta la hora exacta con su artículo', () => {
    expect(
      describeIncidentTime({
        kind: IncidentTimeKind.Exact,
        from: '15:00',
        to: null,
      }),
    ).toBe('a las 3:00 p. m.');
    expect(
      describeIncidentTime({
        kind: IncidentTimeKind.Exact,
        from: '13:05',
        to: null,
      }),
    ).toBe('a la 1:05 p. m.');
  });

  it('redacta la franja horaria', () => {
    expect(
      describeIncidentTime({
        kind: IncidentTimeKind.Range,
        from: '01:00',
        to: '03:00',
      }),
    ).toBe('entre la 1:00 a. m. y las 3:00 a. m.');
  });

  it('redacta la hora no determinada', () => {
    expect(
      describeIncidentTime({
        kind: IncidentTimeKind.Unknown,
        from: null,
        to: null,
      }),
    ).toBe('en hora no determinada');
  });

  it('formatea mediodía y medianoche', () => {
    expect(formatClockTime('00:15')).toBe('12:15 a. m.');
    expect(formatClockTime('12:00')).toBe('12:00 p. m.');
  });

  it('valida la coherencia de cada tipo de hora', () => {
    expect(
      incidentTimeError({ kind: IncidentTimeKind.Exact, from: null, to: null }),
    ).toMatch(/hora del hecho/);
    expect(
      incidentTimeError({
        kind: IncidentTimeKind.Range,
        from: '22:00',
        to: '22:00',
      }),
    ).toMatch(/distintas/);
    expect(
      incidentTimeError({
        kind: IncidentTimeKind.Range,
        from: '23:00',
        to: '01:00',
      }),
    ).toBeNull();
    expect(
      incidentTimeError({
        kind: IncidentTimeKind.Unknown,
        from: '10:00',
        to: null,
      }),
    ).not.toBeNull();
    expect(
      incidentTimeError({
        kind: IncidentTimeKind.Exact,
        from: '25:00',
        to: null,
      }),
    ).not.toBeNull();
  });
});
