import {
  convocationError,
  minutesUploadError,
  newSessionError,
  SESSION_RULE_MESSAGES,
  sessionScheduleError,
} from './council-session-rules';
import { ConvocationModality } from './entities/council-session-convocation.entity';
import { CouncilSessionStatus } from './entities/council-session.entity';

// 14 de diciembre de 2026, 10:00 en Colombia (UTC-5).
const NOW = new Date('2026-12-14T15:00:00Z');
const at = (iso: string) => new Date(iso);

describe('sessionScheduleError', () => {
  it('rechaza una fecha anterior a hoy en Colombia', () => {
    expect(
      sessionScheduleError(
        { heldAt: at('2026-12-13T20:00:00-05:00'), convene: false },
        NOW,
      ),
    ).toBe(SESSION_RULE_MESSAGES.pastDate);
  });

  it('sin convocatoria admite una hora ya pasada de hoy', () => {
    expect(
      sessionScheduleError(
        { heldAt: at('2026-12-14T07:00:00-05:00'), convene: false },
        NOW,
      ),
    ).toBeNull();
  });

  it('con convocatoria exige fecha y hora futuras', () => {
    expect(
      sessionScheduleError(
        { heldAt: at('2026-12-14T07:00:00-05:00'), convene: true },
        NOW,
      ),
    ).toBe(SESSION_RULE_MESSAGES.pastConvocation);
    expect(
      sessionScheduleError(
        { heldAt: at('2026-12-14T18:00:00-05:00'), convene: true },
        NOW,
      ),
    ).toBeNull();
  });

  it('usa la fecha de Colombia y no la de UTC', () => {
    // 23:30 del 14 en Colombia ya es 15 en UTC: sigue siendo hoy.
    expect(
      sessionScheduleError(
        { heldAt: at('2026-12-15T04:30:00Z'), convene: false },
        NOW,
      ),
    ).toBeNull();
  });
});

describe('convocationError', () => {
  const purpose = 'Aprobar el presupuesto';

  it('exige el objeto de la sesión', () => {
    expect(
      convocationError({
        modality: ConvocationModality.InPerson,
        location: 'Salón comunal',
        purpose: '  ',
      }),
    ).toBe(SESSION_RULE_MESSAGES.missingPurpose);
  });

  it('presencial exige el lugar y no admite enlace', () => {
    expect(
      convocationError({ modality: ConvocationModality.InPerson, purpose }),
    ).toBe(SESSION_RULE_MESSAGES.missingLocation);
    expect(
      convocationError({
        modality: ConvocationModality.InPerson,
        location: 'Salón comunal',
        meetingUrl: 'https://meet.example.com/x',
        purpose,
      }),
    ).toBe(SESSION_RULE_MESSAGES.meetingUrlInPerson);
    expect(
      convocationError({
        modality: ConvocationModality.InPerson,
        location: 'Salón comunal',
        purpose,
      }),
    ).toBeNull();
  });

  it('virtual exige un enlace https', () => {
    expect(
      convocationError({ modality: ConvocationModality.Virtual, purpose }),
    ).toBe(SESSION_RULE_MESSAGES.missingMeetingUrl);
    expect(
      convocationError({
        modality: ConvocationModality.Virtual,
        meetingUrl: 'http://meet.example.com/x',
        purpose,
      }),
    ).toBe(SESSION_RULE_MESSAGES.invalidMeetingUrl);
    expect(
      convocationError({
        modality: ConvocationModality.Virtual,
        meetingUrl: 'https://meet.example.com/x',
        purpose,
      }),
    ).toBeNull();
  });
});

describe('newSessionError', () => {
  it('exige la convocatoria solo cuando se va a enviar', () => {
    const heldAt = at('2026-12-20T18:00:00-05:00');
    expect(newSessionError({ heldAt, convene: true }, NOW)).toBe(
      SESSION_RULE_MESSAGES.missingConvocation,
    );
    expect(
      newSessionError(
        {
          heldAt,
          convene: false,
          convocation: {
            modality: ConvocationModality.InPerson,
            location: 'Salón',
            purpose: 'x',
          },
        },
        NOW,
      ),
    ).toBe(SESSION_RULE_MESSAGES.unexpectedConvocation);
    expect(newSessionError({ heldAt, convene: false }, NOW)).toBeNull();
  });
});

describe('minutesUploadError', () => {
  const held = at('2026-12-14T09:00:00-05:00');

  it('admite el acta después de la sesión, mientras no se envíe a firma', () => {
    for (const status of [
      CouncilSessionStatus.Convened,
      CouncilSessionStatus.AwaitingMinutes,
      CouncilSessionStatus.MinutesLoaded,
    ]) {
      expect(minutesUploadError({ status, heldAt: held }, NOW)).toBeNull();
    }
  });

  it('rechaza el acta antes de la hora de la sesión', () => {
    expect(
      minutesUploadError(
        {
          status: CouncilSessionStatus.AwaitingMinutes,
          heldAt: at('2026-12-14T11:00:00-05:00'),
        },
        NOW,
      ),
    ).toBe(SESSION_RULE_MESSAGES.minutesBeforeSession);
  });

  it('rechaza el acta fuera de los estados abiertos', () => {
    for (const status of [
      CouncilSessionStatus.CollectingSignatures,
      CouncilSessionStatus.Closed,
      CouncilSessionStatus.Cancelled,
    ]) {
      expect(minutesUploadError({ status, heldAt: held }, NOW)).toBe(
        SESSION_RULE_MESSAGES.minutesClosed,
      );
    }
  });
});
