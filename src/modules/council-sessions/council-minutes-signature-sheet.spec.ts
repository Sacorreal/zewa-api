import type { PdfBlock } from '../../utils/pdf';
import {
  councilMinutesSignatureSheet,
  type SheetSigner,
  type SignatureSheetData,
} from './council-minutes-signature-sheet';
import { CouncilSessionKind } from './entities/council-session.entity';
import { SessionRole } from './entities/council-session-signer.entity';

const IMAGE = Buffer.from('png');
const ANSWERED_AT = new Date('2026-12-14T20:00:00Z');

const signer = (overrides: Partial<SheetSigner>): SheetSigner => ({
  name: 'Ana Pérez',
  sessionRole: SessionRole.Councillor,
  signed: true,
  answeredAt: ANSWERED_AT,
  ipAddress: '10.0.0.1',
  comment: null,
  image: null,
  ...overrides,
});

const data = (signers: SheetSigner[]): SignatureSheetData => ({
  tenantName: 'Conjunto Los Pinos',
  logo: null,
  minutesCode: 'ACTA-CA-2026-007',
  kind: CouncilSessionKind.Ordinary,
  heldAt: new Date('2026-12-10T23:00:00Z'),
  minutesSha256: 'a'.repeat(64),
  signers,
});

const signatures = (blocks: PdfBlock[]) =>
  blocks.filter(
    (block): block is Extract<PdfBlock, { type: 'signature' }> =>
      block.type === 'signature',
  );

describe('councilMinutesSignatureSheet', () => {
  it('titula con el código del acta y pone la huella en el pie', () => {
    const sheet = councilMinutesSignatureSheet(data([signer({})]));

    expect(sheet.title).toBe('Hoja de firmas – Acta ACTA-CA-2026-007');
    expect(sheet.footer).toContain('a'.repeat(64));
  });

  it('ordena por rol y usa la imagen solo si la hay, siempre con el texto', () => {
    const sheet = councilMinutesSignatureSheet(
      data([
        signer({ name: 'Carlos', comment: 'De acuerdo' }),
        signer({
          name: 'Beatriz',
          sessionRole: SessionRole.Secretary,
          image: IMAGE,
        }),
        signer({ name: 'Andrés', sessionRole: SessionRole.President }),
      ]),
    );

    const blocks = signatures(sheet.blocks);
    expect(blocks.map(({ lines }) => lines[0])).toEqual([
      'Firmado electrónicamente por: Andrés',
      'Firmado electrónicamente por: Beatriz',
      'Firmado electrónicamente por: Carlos',
    ]);
    expect(blocks.map(({ image }) => image)).toEqual([
      undefined,
      IMAGE,
      undefined,
    ]);
    expect(blocks[1].lines).toContain('Rol en la sesión: Secretario');
    expect(blocks[2].lines).toContain('Comentario: De acuerdo');
    expect(blocks[0].lines).toContain('Dirección IP: 10.0.0.1');
  });

  it('lista a quienes no firmaron con su comentario', () => {
    const sheet = councilMinutesSignatureSheet(
      data([
        signer({ name: 'Ana' }),
        signer({
          name: 'Luis',
          signed: false,
          comment: 'No estuve en la sesión',
        }),
      ]),
    );

    expect(signatures(sheet.blocks)).toHaveLength(1);
    const table = sheet.blocks.find((block) => block.type === 'table');
    expect(table).toMatchObject({
      rows: [
        [
          'Luis',
          'Consejero',
          expect.any(String) as string,
          'No estuve en la sesión',
        ],
      ],
    });
    expect(sheet.blocks).toContainEqual(
      expect.objectContaining({ text: 'Firmantes que no firmaron' }),
    );
  });

  it('sin firmas omite la sección de firmas', () => {
    const sheet = councilMinutesSignatureSheet(
      data([signer({ signed: false, comment: 'No' })]),
    );

    expect(sheet.blocks).not.toContainEqual(
      expect.objectContaining({ text: 'Firmas' }),
    );
  });
});
