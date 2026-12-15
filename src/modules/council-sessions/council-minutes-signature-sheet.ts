import { describeSessionKind } from '../../shared/notifications/email/templates/council-session-formatters';
import { describeSessionRole } from '../../shared/notifications/email/templates/council-minutes-signature.templates';
import { formatColombiaDateTime } from '../../utils/colombia-date';
import type { PdfBlock, PdfDocumentDefinition } from '../../utils/pdf';
import type { CouncilSessionKind } from './entities/council-session.entity';
import { SessionRole } from './entities/council-session-signer.entity';

export const SIGNATURE_SHEET_LEGAL_NOTICE =
  'Firmas electrónicas con la misma validez jurídica de la firma manuscrita (Ley 527 de 1999 y Decreto 2364 de 2012).';

/** Respuesta de un firmante tal como entra a la hoja (la imagen ya leída del storage). */
export interface SheetSigner {
  name: string;
  sessionRole: SessionRole;
  signed: boolean;
  answeredAt: Date;
  ipAddress: string | null;
  comment: string | null;
  /** Copia PNG de la firma registrada al firmar; `null` = solo texto. */
  image: Buffer | null;
}

export interface SignatureSheetData {
  tenantName: string;
  logo: Buffer | null;
  minutesCode: string;
  kind: CouncilSessionKind;
  heldAt: Date;
  minutesSha256: string;
  signers: readonly SheetSigner[];
}

const ROLE_ORDER: Record<SessionRole, number> = {
  [SessionRole.President]: 0,
  [SessionRole.Secretary]: 1,
  [SessionRole.Councillor]: 2,
};

/** Presidente, Secretario y luego los Consejeros por nombre. */
export const bySessionRole = (a: SheetSigner, b: SheetSigner): number =>
  ROLE_ORDER[a.sessionRole] - ROLE_ORDER[b.sessionRole] ||
  a.name.localeCompare(b.name, 'es');

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

function signedBlock(signer: SheetSigner): PdfBlock {
  return {
    type: 'signature',
    image: signer.image ?? undefined,
    lines: [
      `Firmado electrónicamente por: ${signer.name}`,
      `Rol en la sesión: ${describeSessionRole(signer.sessionRole)}`,
      `Fecha y hora: ${formatColombiaDateTime(signer.answeredAt)}`,
      ...(signer.ipAddress ? [`Dirección IP: ${signer.ipAddress}`] : []),
      ...(signer.comment ? [`Comentario: ${signer.comment}`] : []),
    ],
  };
}

function notSignedBlocks(signers: readonly SheetSigner[]): PdfBlock[] {
  if (!signers.length) return [];
  return [
    { type: 'heading', text: 'Firmantes que no firmaron', level: 2 },
    {
      type: 'table',
      columns: ['Nombre', 'Rol en la sesión', 'Fecha y hora', 'Comentario'],
      rows: signers.map((signer) => [
        signer.name,
        describeSessionRole(signer.sessionRole),
        formatColombiaDateTime(signer.answeredAt),
        signer.comment ?? '',
      ]),
    },
  ];
}

/**
 * Hoja de firmas que se une al acta al cerrar la sesión: la firma de quien
 * firmó (imagen si la registró, siempre el texto «Firmado electrónicamente
 * por») y la respuesta con su comentario de quien no firmó. El pie lleva la
 * huella del acta firmada.
 */
export function councilMinutesSignatureSheet(
  data: SignatureSheetData,
): PdfDocumentDefinition {
  const ordered = [...data.signers].sort(bySessionRole);
  const signed = ordered.filter((signer) => signer.signed);
  const notSigned = ordered.filter((signer) => !signer.signed);
  return {
    title: `Hoja de firmas – Acta ${data.minutesCode}`,
    logo: data.logo ? { image: data.logo, width: 80 } : undefined,
    metadata: {
      author: data.tenantName,
      subject: `Hoja de firmas del acta ${data.minutesCode}`,
    },
    blocks: [
      {
        type: 'fields',
        items: [
          { label: 'Copropiedad', value: data.tenantName },
          {
            label: 'Sesión',
            value: capitalize(describeSessionKind(data.kind)),
          },
          { label: 'Fecha y hora', value: formatColombiaDateTime(data.heldAt) },
          { label: 'Acta', value: data.minutesCode },
        ],
      },
      ...(signed.length
        ? [
            { type: 'heading', text: 'Firmas', level: 2 } as const,
            ...signed.map(signedBlock),
          ]
        : []),
      ...notSignedBlocks(notSigned),
      { type: 'paragraph', text: SIGNATURE_SHEET_LEGAL_NOTICE },
    ],
    footer: `Huella SHA-256 del acta: ${data.minutesSha256}`,
  };
}
