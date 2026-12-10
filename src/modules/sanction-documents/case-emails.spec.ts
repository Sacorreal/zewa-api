import { staffNoticeEmail } from './case-emails';

describe('staffNoticeEmail', () => {
  it('saluda al destinatario y enlaza la ficha del expediente con su estado', () => {
    const email = staffNoticeEmail(
      {
        processCode: 'CRL-PSC-3101-2026-1',
        unitLocation: 'Torre 3 - Apartamento 101',
      },
      {
        recipientName: 'Consejo de Administración',
        subject: 'Clasificación confirmada',
        paragraphs: ['El Consejo confirmó la conducta.'],
        statusLabel: 'Clasificado',
        caseUrl: 'https://app.test/conjunto/procesos-sancionatorios/1',
      },
    );
    expect(email.subject).toBe(
      'Clasificación confirmada – Expediente CRL-PSC-3101-2026-1 – Torre 3 - Apartamento 101',
    );
    expect(email.blocks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          text: 'Hola, Consejo de Administración:',
        }),
        expect.objectContaining({
          label: 'Estado actual',
          value: 'Clasificado',
        }),
        expect.objectContaining({
          label: 'VER EXPEDIENTE',
          url: 'https://app.test/conjunto/procesos-sancionatorios/1',
        }),
      ]),
    );
  });
});
