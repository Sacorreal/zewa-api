import { SanctionProcessType } from '../../sanction-processes/entities/sanction-process.entity';
import { FineRuleOrigin, FineUnit } from './fine-rule';
import { ipaRule } from './fine-rule.fixtures';
import { legalCapWarnings, validateRuleSet } from './fine-rule-set';

describe('validateRuleSet', () => {
  it('acepta una tabla bien formada', () => {
    expect(validateRuleSet([ipaRule()], 'TENANT')).toEqual([]);
  });

  it('rechaza claves repetidas y más de una regla IPA', () => {
    const errors = validateRuleSet([ipaRule(), ipaRule()], 'TENANT');
    expect(errors).toEqual(
      expect.arrayContaining([
        'Claves de regla repetidas: ipa.',
        'La tabla admite una sola regla IPA.',
      ]),
    );
  });

  it('una regla del agente sin cita no se confirma como tal', () => {
    expect(validateRuleSet([ipaRule({ citations: [] })], 'TENANT')).toEqual([
      expect.stringContaining('Asúmela como regla del administrador'),
    ]);
    expect(
      validateRuleSet(
        [ipaRule({ citations: [], origin: FineRuleOrigin.Administrator })],
        'TENANT',
      ),
    ).toEqual([]);
  });

  it('exige ventana de reincidencia, unidades coherentes y escala desde la primera vez', () => {
    const errors = validateRuleSet(
      [
        ipaRule({
          recidivism: null,
          steps: [
            { fromOccurrence: 2, value: 1, unit: FineUnit.Pesos },
            { fromOccurrence: 3, value: 2, unit: FineUnit.Installments },
          ],
        }),
      ],
      'TENANT',
    );
    expect(errors).toHaveLength(3);
  });

  it('la tabla de una asamblea solo admite la regla IPA', () => {
    const psc = ipaRule({
      key: 'ruido',
      processType: SanctionProcessType.Coexistence,
      conduct: { name: 'Ruido', description: 'Ruido excesivo.' },
    });
    expect(validateRuleSet([psc], 'ASSEMBLY')).toEqual([
      expect.stringContaining('solo admite la regla de participación'),
    ]);
  });

  it('una conducta PSC necesita nombre y descripción', () => {
    const psc = ipaRule({
      key: 'ruido',
      processType: SanctionProcessType.Coexistence,
    });
    expect(validateRuleSet([psc], 'TENANT')).toEqual([
      expect.stringContaining('nombra y describe la conducta'),
    ]);
  });
});

describe('legalCapWarnings', () => {
  it('avisa cuando la escala o el tope superan dos cuotas', () => {
    expect(legalCapWarnings([ipaRule()])).toEqual([]);
    expect(
      legalCapWarnings([
        ipaRule({
          steps: [{ fromOccurrence: 1, value: 250, unit: FineUnit.Percent }],
          recidivism: null,
        }),
      ]),
    ).toHaveLength(1);
  });
});
