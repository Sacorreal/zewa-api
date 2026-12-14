import type { EmailBlock } from '../../shared/notifications/email/templates/email-layout';
import { SanctionDocumentKind } from '../sanction-cases/entities/sanction-document.entity';
import type { CaseEmailContext } from './case-emails';
import {
  PSC_NOTICE_EMAILS,
  PSC_NOTICE_USES,
  PscNoticeUse,
  pscConciliationCopyEmail,
  pscNotificationEmail,
  pscSanctionRemittanceEmail,
} from './psc-case-emails';
import { MissingTemplateVariablesError } from './template-variables';

const context: CaseEmailContext = {
  tenantName: 'Conjunto Los Robles',
  processCode: 'CRL-PSC-3101-2026-1',
  unitLocation: 'Torre 3 - Apartamento 101',
  reason: 'Ruido después de las 10 p. m.',
  caseStatusUrl: 'https://app.test/expedientes/token',
};

const values = {
  respondentNames: 'Luis Mora',
  respondentCapacity: 'arrendatario',
  conduct: 'Ruido excesivo',
  resolutionNumber: 'RES-2026-007',
  judicialDeadline: '15 de febrero de 2027',
};

const texts = (blocks: EmailBlock[]) =>
  blocks.map((block) =>
    'text' in block ? block.text : 'label' in block ? block.label : '',
  );
const hasButton = (blocks: EmailBlock[]) =>
  blocks.some(({ kind }) => kind === 'button');

describe('EMAIL-NOTIFICACION PSC', () => {
  it('arma asunto, emisor e indicaciones de la fila de la tabla de usos', () => {
    const email = pscNotificationEmail(context, {
      recipientName: 'Luis Mora',
      use: PscNoticeUse.AppealDismissed,
      values,
      issuedOn: '10 de enero de 2027',
    });
    expect(email.subject).toBe(
      'NOTIFICACIÓN – Decisión del recurso de reposición – Torre 3 - Apartamento 101 – Expediente CRL-PSC-3101-2026-1',
    );
    const body = texts(email.blocks).join('\n');
    expect(body).toContain('Estimado(a) Luis Mora:');
    expect(body).toContain(
      'La Administración y el Consejo de Administración del Conjunto Los Robles',
    );
    expect(body).toContain('antes del 15 de febrero de 2027');
    expect(body).toContain('Adjunto:');
    expect(email.blocks).toContainEqual(
      expect.objectContaining({ url: context.caseStatusUrl }),
    );
  });

  it('sin adjunto omite la instrucción del adjunto', () => {
    const email = pscNotificationEmail(context, {
      recipientName: 'Luis Mora',
      use: PscNoticeUse.DefenseReminder,
      values: {
        defenseDeadline: '20 de enero de 2027',
        defenseFormUrl: 'https://app.test/expedientes/token/descargos',
      },
    });
    const body = texts(email.blocks).join('\n');
    expect(body).not.toContain('Adjunto:');
    expect(body).toContain('vence el 20 de enero de 2027');
    expect(hasButton(email.blocks)).toBe(true);
  });

  it('la cancelación de la audiencia no lleva el enlace de consulta', () => {
    const email = pscNotificationEmail(context, {
      recipientName: 'Marta Díaz',
      use: PscNoticeUse.ConciliationCancelled,
      values: { conciliationHearingDate: '5 de febrero de 2027' },
    });
    expect(email.blocks).not.toContainEqual(
      expect.objectContaining({ url: context.caseStatusUrl }),
    );
    expect(texts(email.blocks).join('\n')).toContain(
      'El Comité de Convivencia del Conjunto Los Robles',
    );
  });

  it('la invitación a la parte afectada no lleva el enlace de renuncia', () => {
    const hearing = {
      conciliationHearingDate: '5 de febrero de 2027',
      conciliationHearingTime: '6:00 p. m.',
      conciliationHearingPlace: 'salón comunal',
      conciliationWaiverUrl: 'https://app.test/renuncia',
    };
    const forRespondent = pscNotificationEmail(context, {
      recipientName: 'Luis Mora',
      use: PscNoticeUse.ConciliationInvitation,
      values: hearing,
    });
    const forAffected = pscNotificationEmail(context, {
      recipientName: 'Marta Díaz',
      use: PscNoticeUse.ConciliationInvitationAffectedParty,
      values: hearing,
    });
    const linksWaiver = (blocks: EmailBlock[]) =>
      blocks.some(
        (block) => 'url' in block && block.url === 'https://app.test/renuncia',
      );
    expect(linksWaiver(forRespondent.blocks)).toBe(true);
    expect(linksWaiver(forAffected.blocks)).toBe(false);
  });

  it('la etapa de conciliación no enlaza la consulta pública del expediente', () => {
    const conciliationValues = {
      ...values,
      conciliationHearingDate: '5 de febrero de 2027',
      conciliationHearingTime: '6:00 p. m.',
      conciliationHearingPlace: 'salón comunal',
      conciliationWaiverUrl: 'https://app.test/renuncia',
      conciliationDeadline: '20 de febrero de 2027',
      conciliationCommitments: '1. Bajar el volumen.',
    };
    const linksCase = (blocks: EmailBlock[]) =>
      blocks.some(
        (block) => 'url' in block && block.url === context.caseStatusUrl,
      );
    for (const use of [
      PscNoticeUse.ConciliationInvitation,
      PscNoticeUse.ConciliationInvitationAffectedParty,
      PscNoticeUse.ConciliationClosure,
    ]) {
      const email = pscNotificationEmail(context, {
        recipientName: 'Luis Mora',
        use,
        values: conciliationValues,
        issuedOn: '1 de febrero de 2027',
      });
      expect(linksCase(email.blocks)).toBe(false);
    }
    const copy = pscConciliationCopyEmail(context, {
      recipientName: 'Ana Ruiz',
      document: {
        kind: SanctionDocumentKind.ClosureConciliated,
        title: 'Auto de cierre por acuerdo de conciliación',
        issuedOn: '2027-02-10',
      },
      values: conciliationValues,
    });
    expect(linksCase(copy.blocks)).toBe(false);
  });

  it('no se genera si falta una variable de la fila', () => {
    expect(() =>
      pscNotificationEmail(context, {
        recipientName: 'Luis Mora',
        use: PscNoticeUse.MeasureApplication,
        values: { nonPecuniaryMeasure: 'restricción del uso del gimnasio' },
      }),
    ).toThrow(MissingTemplateVariablesError);
  });

  it('el recordatorio y la invitación no generan copia informativa', () => {
    expect(PSC_NOTICE_USES[PscNoticeUse.DefenseReminder].informativeCopy).toBe(
      false,
    );
    expect(
      PSC_NOTICE_USES[PscNoticeUse.ConciliationInvitation].informativeCopy,
    ).toBe(false);
  });
});

describe('correos de los actos PSC', () => {
  const document = {
    kind: SanctionDocumentKind.NoSanctionResolution,
    title: 'Resolución de no sanción',
    issuedOn: '2027-01-10',
  };

  it('notifica el acto con su fila de la tabla de usos', () => {
    const email = PSC_NOTICE_EMAILS.formalNotice(context, {
      recipientName: 'Luis Mora',
      document,
      values,
    });
    expect(email.subject).toContain('NOTIFICACIÓN – Resolución de no sanción');
    expect(texts(email.blocks)).toContain('Fecha de emisión');
  });

  it('la copia informativa nombra al responsable y la conducta, sin botones', () => {
    const email = PSC_NOTICE_EMAILS.informativeCopy!(context, {
      recipientName: 'Olga Pérez',
      document: {
        kind: SanctionDocumentKind.SanctionResolutionWithDefense,
        title: 'Resolución de sanción',
        issuedOn: '2027-01-10',
      },
      values,
      action: { label: 'PRESENTAR REPOSICIÓN', url: 'https://x', until: 'hoy' },
    })!;
    expect(email.subject).toBe(
      'COPIA INFORMATIVA – Resolución de sanción RES-2026-007 – Torre 3 - Apartamento 101 – Expediente CRL-PSC-3101-2026-1',
    );
    const body = texts(email.blocks).join('\n');
    expect(body).toContain('se adelanta con Luis Mora (arrendatario)');
    expect(email.blocks).toContainEqual(
      expect.objectContaining({ label: 'Conducta', value: 'Ruido excesivo' }),
    );
    expect(hasButton(email.blocks)).toBe(false);
  });

  it('nombra la citación como «Citación a descargos»', () => {
    const email = PSC_NOTICE_EMAILS.informativeCopy!(context, {
      recipientName: 'Olga Pérez',
      document: {
        kind: SanctionDocumentKind.Summons,
        title: 'Citación a descargos PSC',
        issuedOn: '2027-01-10',
      },
      values,
    })!;
    expect(email.title).toBe('Citación a descargos');
  });
});

describe('EMAIL-DESCARGOS PSC', () => {
  const summons = {
    kind: SanctionDocumentKind.Summons,
    title: 'Citación a descargos — proceso sancionatorio de convivencia',
    issuedOn: '2027-01-10',
  };
  const summonsValues = {
    ...values,
    occurredOn: '18 de noviembre de 2026',
    occurredPlace: 'Balcón del apartamento',
    defenseDeadline: '22 de enero de 2027',
    defenseFormUrl: 'https://app.test/expedientes/token/descargos',
  };

  it('notifica la citación con los hechos, la conducta, el plazo y el botón', () => {
    const email = PSC_NOTICE_EMAILS.formalNotice(context, {
      recipientName: 'Luis Mora',
      document: summons,
      values: summonsValues,
    });
    expect(email.subject).toBe(
      'NOTIFICACIÓN – Citación a descargos – Proceso sancionatorio de convivencia – Torre 3 - Apartamento 101 – Expediente CRL-PSC-3101-2026-1',
    );
    expect(email.blocks).toContainEqual(
      expect.objectContaining({
        label: 'Hechos',
        value: 'ocurridos el 18 de noviembre de 2026 en Balcón del apartamento',
      }),
    );
    expect(email.blocks).toContainEqual(
      expect.objectContaining({
        label: 'Plazo para presentar descargos',
        value: 'hasta el 22 de enero de 2027',
      }),
    );
    expect(email.blocks).toContainEqual(
      expect.objectContaining({
        kind: 'button',
        url: summonsValues.defenseFormUrl,
      }),
    );
    expect(texts(email.blocks).join('\n')).toContain('Ley 527 de 1999');
  });

  it('no se genera si falta el plazo de descargos', () => {
    expect(() =>
      PSC_NOTICE_EMAILS.formalNotice(context, {
        recipientName: 'Luis Mora',
        document: summons,
        values: { ...summonsValues, defenseDeadline: null },
      }),
    ).toThrow(MissingTemplateVariablesError);
  });

  it('el recordatorio usa su fila de la tabla de usos, con el botón', () => {
    const email = PSC_NOTICE_EMAILS.defenseReminder!(context, {
      recipientName: 'Luis Mora',
      values: summonsValues,
    });
    expect(email.subject).toContain(
      'NOTIFICACIÓN – Recordatorio del plazo para presentar descargos',
    );
    expect(texts(email.blocks).join('\n')).toContain(
      'vence el 22 de enero de 2027',
    );
    expect(hasButton(email.blocks)).toBe(true);
  });
});

describe('OFICIO-REMISION-SANCION PSC', () => {
  const remittance = (overrides: Record<string, string | null> = {}) =>
    pscSanctionRemittanceEmail(context, {
      recipientName: 'Luis Mora',
      issuedOn: '10 de diciembre de 2026',
      ownerNames: 'Ana Gómez',
      resolutionNumber: 'RES-2026-007',
      appealFormUrl: 'https://app.test/expedientes/token/reposicion',
      appealDeadline: '18 de diciembre de 2026',
      judicialDeadline: '12 de enero de 2027',
      accountingChargeOn: '13 de enero de 2027',
      values: {
        ...values,
        sanctionDescription: 'amonestación escrita',
        enforcementNotice:
          'La medida quedará consignada en el historial de la unidad.',
        ...overrides,
      },
    });

  it('describe la sanción impuesta al responsable, con la reposición y la consulta', () => {
    const email = remittance();
    expect(email.subject).toBe(
      'NOTIFICACIÓN – Resolución de sanción RES-2026-007 – Expediente CRL-PSC-3101-2026-1 – Torre 3 - Apartamento 101',
    );
    const body = texts(email.blocks).join('\n');
    expect(body).toContain(
      'imponer a Luis Mora amonestación escrita, por la conducta Ruido excesivo',
    );
    expect(body).toContain('radicando su escrito en físico');
    expect(body).toContain('consignada en el historial');
    expect(hasButton(email.blocks)).toBe(true);
  });

  it('no se genera si falta el aviso de ejecución', () => {
    expect(() => remittance({ enforcementNotice: null })).toThrow(
      MissingTemplateVariablesError,
    );
  });
});

describe('aplicación de la medida y su cierre (paso 5.7)', () => {
  const measureValues = {
    ...values,
    nonPecuniaryMeasure: 'restricción del uso del salón comunal',
    measureStartsOn: '1 de marzo de 2027',
    measureEndsOn: '31 de marzo de 2027',
  };
  const measure = PSC_NOTICE_EMAILS.measureApplication!;

  it('comunica las fechas de la medida sin adjunto y con el enlace de consulta', () => {
    const email = measure.notice(context, {
      recipientName: 'Luis Mora',
      values: measureValues,
    });
    expect(email.subject).toBe(
      'NOTIFICACIÓN – Aplicación de la medida – Torre 3 - Apartamento 101 – Expediente CRL-PSC-3101-2026-1',
    );
    const body = texts(email.blocks).join('\n');
    expect(body).toContain(
      'La medida restricción del uso del salón comunal se aplicará desde el 1 de marzo de 2027 hasta el 31 de marzo de 2027, conforme a la Resolución No. RES-2026-007.',
    );
    expect(body).not.toContain('Adjunto:');
    expect(email.blocks).toContainEqual(
      expect.objectContaining({ url: context.caseStatusUrl }),
    );
  });

  it('la copia informativa nombra la aplicación de la medida, sin fecha de emisión ni botones', () => {
    const email = measure.informativeCopy!(context, {
      recipientName: 'Ana Rojas',
      values: measureValues,
    });
    expect(email.subject).toBe(
      'COPIA INFORMATIVA – Aplicación de la medida – Torre 3 - Apartamento 101 – Expediente CRL-PSC-3101-2026-1',
    );
    expect(texts(email.blocks)).not.toContain('Fecha de emisión');
    expect(hasButton(email.blocks)).toBe(false);
  });

  it('el auto de cierre por cumplimiento usa su fila y genera copia informativa', () => {
    const document = {
      kind: SanctionDocumentKind.ClosureMeasureFulfilled,
      title: 'Auto de cierre por cumplimiento de la medida',
      issuedOn: '2027-04-01',
    };
    const notice = PSC_NOTICE_EMAILS.formalNotice(context, {
      recipientName: 'Luis Mora',
      document,
      values,
    });
    expect(notice.subject).toContain(
      PSC_NOTICE_USES[PscNoticeUse.ClosureMeasureFulfilled].notifiedDocument,
    );
    expect(
      PSC_NOTICE_EMAILS.informativeCopy!(context, {
        recipientName: 'Ana Rojas',
        document,
        values,
      }),
    ).not.toBeNull();
  });
});
