import { CouncilRole } from '../council/entities/council-member.entity';
import {
  SessionRole,
  SignerAnswer,
} from './entities/council-session-signer.entity';
import { CouncilSessionStatus } from './entities/council-session.entity';
import {
  allSignersAnswered,
  SIGNER_RULE_MESSAGES,
  signatureAnswerError,
  signatureRequestError,
  signersError,
  suggestedSessionRole,
  tallySignatures,
} from './signers-rules';

const active = new Set(['a', 'b', 'c', 'd']);
const signer = (councilMemberId: string, sessionRole: SessionRole) => ({
  councilMemberId,
  sessionRole,
});

describe('signersError', () => {
  it('acepta un Presidente, un Secretario y consejeros', () => {
    expect(
      signersError(
        [
          signer('a', SessionRole.Secretary),
          signer('b', SessionRole.President),
          signer('c', SessionRole.Councillor),
        ],
        active,
      ),
    ).toBeNull();
  });

  it('exige al menos dos firmantes', () => {
    expect(signersError([signer('a', SessionRole.President)], active)).toBe(
      SIGNER_RULE_MESSAGES.tooFew,
    );
  });

  it('rechaza repetidos y miembros que no están activos', () => {
    expect(
      signersError(
        [
          signer('a', SessionRole.President),
          signer('a', SessionRole.Secretary),
        ],
        active,
      ),
    ).toBe(SIGNER_RULE_MESSAGES.repeated);
    expect(
      signersError(
        [
          signer('a', SessionRole.President),
          signer('z', SessionRole.Secretary),
        ],
        active,
      ),
    ).toBe(SIGNER_RULE_MESSAGES.notActive);
  });

  it('exige exactamente un Presidente y un Secretario', () => {
    expect(
      signersError(
        [
          signer('a', SessionRole.Councillor),
          signer('b', SessionRole.Secretary),
        ],
        active,
      ),
    ).toBe(SIGNER_RULE_MESSAGES.president);
    expect(
      signersError(
        [
          signer('a', SessionRole.President),
          signer('b', SessionRole.President),
          signer('c', SessionRole.Secretary),
        ],
        active,
      ),
    ).toBe(SIGNER_RULE_MESSAGES.president);
    expect(
      signersError(
        [
          signer('a', SessionRole.President),
          signer('b', SessionRole.Councillor),
        ],
        active,
      ),
    ).toBe(SIGNER_RULE_MESSAGES.secretary);
  });
});

describe('reglas de la firma', () => {
  it('sugiere el rol de sesión desde el cargo permanente', () => {
    expect(suggestedSessionRole(CouncilRole.President)).toBe(
      SessionRole.President,
    );
    expect(suggestedSessionRole(CouncilRole.Member)).toBe(
      SessionRole.Councillor,
    );
  });

  it('exige comentario al no firmar', () => {
    expect(
      signatureAnswerError({ answer: SignerAnswer.NotSigned, comment: ' ' }),
    ).toBe(SIGNER_RULE_MESSAGES.commentRequired);
    expect(
      signatureAnswerError({ answer: SignerAnswer.NotSigned, comment: 'No' }),
    ).toBeNull();
    expect(signatureAnswerError({ answer: SignerAnswer.Signed })).toBeNull();
  });

  it('solo pide firmas de un acta cargada', () => {
    expect(
      signatureRequestError({ status: CouncilSessionStatus.MinutesLoaded }),
    ).toBeNull();
    expect(
      signatureRequestError({
        status: CouncilSessionStatus.CollectingSignatures,
      }),
    ).toBe(SIGNER_RULE_MESSAGES.notLoaded);
  });

  it('cuenta las respuestas y sabe cuándo respondieron todos', () => {
    const signers = [
      { answer: SignerAnswer.Signed },
      { answer: SignerAnswer.NotSigned },
      { answer: SignerAnswer.Pending },
    ];
    expect(tallySignatures(signers)).toEqual({
      signed: 1,
      notSigned: 1,
      pending: 1,
      total: 3,
    });
    expect(allSignersAnswered(signers)).toBe(false);
    expect(allSignersAnswered(signers.slice(0, 2))).toBe(true);
    expect(allSignersAnswered([])).toBe(false);
  });
});
