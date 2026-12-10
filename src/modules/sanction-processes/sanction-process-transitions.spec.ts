import { SanctionProcessStatus as S } from './entities/sanction-process.entity';
import {
  assertTransition,
  availableActions,
  SanctionProcessAction as A,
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
