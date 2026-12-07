import { ContextLayerScope } from '../agent-context/agent-context.types';
import {
  type LabeledSource,
  labelDocuments,
  SourceRole,
  verifyCitations,
} from './labeled-sources';

const ref = (id: string) => ({
  id,
  name: `Documento ${id}`,
  fileName: `${id}.pdf`,
  contentType: 'application/pdf',
  sizeBytes: 10,
  fingerprint: `huella-${id}`,
  read: () => Promise.resolve(Buffer.from('%PDF-')),
});

const source = (
  label: string,
  role: SourceRole,
  omission = null,
): LabeledSource => ({
  label,
  role,
  documentId: `id-${label}`,
  name: `Documento ${label}`,
  fileName: `${label}.pdf`,
  omission,
});

const citation = (documentLabel: string) => ({
  documentLabel,
  article: '1',
  numeral: null,
  page: null,
  excerpt: 'Texto.',
});

describe('labeled-sources', () => {
  it('etiqueta normas por capa (D) y luego pruebas (P)', () => {
    const labeled = labelDocuments(
      [
        {
          scope: ContextLayerScope.Platform,
          title: 'ZEWA',
          documents: [ref('a')],
        },
        {
          scope: ContextLayerScope.Tenant,
          title: 'Conjunto',
          documents: [ref('b')],
        },
        {
          scope: ContextLayerScope.Process,
          title: 'Asamblea',
          documents: [ref('c')],
        },
      ],
      [ref('d')],
    );
    expect(labeled.map(({ label, role }) => [label, role])).toEqual([
      ['D1', SourceRole.Platform],
      ['D2', SourceRole.Tenant],
      ['D3', SourceRole.Assembly],
      ['P1', SourceRole.Evidence],
    ]);
  });

  it('solo valida citas a normas que el modelo recibió', () => {
    const sources = [
      source('D1', SourceRole.Tenant),
      source('D2', SourceRole.Tenant, 'OVER_BUDGET' as never),
      source('P1', SourceRole.Evidence),
    ];
    const check = verifyCitations(
      [citation('D1'), citation('D2'), citation('P1'), citation('D9')],
      sources,
    );
    expect(check.citations).toEqual([
      expect.objectContaining({
        documentLabel: 'D1',
        documentId: 'id-D1',
        documentName: 'Documento D1',
      }),
    ]);
    expect(check.discarded).toEqual(['D2', 'P1', 'D9']);
  });
});
