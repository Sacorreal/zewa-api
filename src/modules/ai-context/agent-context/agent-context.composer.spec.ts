import type { TenantDocumentsService } from '../../tenants/tenant-documents.service';
import type { PlatformDocumentsService } from '../platform-documents.service';
import { AgentContextComposer } from './agent-context.composer';
import { ContextLayerScope } from './agent-context.types';
import { ProcessContextSource } from './process-context-source';
import {
  ProcessContextRegistry,
  UnknownProcessContextError,
} from './process-context.registry';

const TENANT_ID = '3f1c2a4e-8b7d-4c1a-9e2f-0a1b2c3d4e5f';

const documentNamed = (id: string, name: string) => ({
  id,
  name,
  storageKey: `k/${id}`,
  fileName: `${id}.pdf`,
  contentType: 'application/pdf',
  sizeBytes: 10,
  uploadedById: 'root',
  createdAt: new Date(),
});
const LAW = documentNamed('ley', 'Ley 675 de 2001');
const REGULATION = documentNamed('reglamento', 'Reglamento del conjunto');

class AbsenceSanctionSource extends ProcessContextSource {
  readonly kind = 'ASSEMBLY_ABSENCE_SANCTION';
  readonly title = 'Sancionatorio por inasistencia';
  readonly loadDocuments = jest.fn().mockResolvedValue([
    {
      id: 'acta',
      name: 'Acta de asamblea',
      fileName: 'acta.pdf',
      contentType: 'application/pdf',
      sizeBytes: 5,
      read: () => Promise.resolve(Buffer.from('acta')),
    },
  ]);
}

describe('AgentContextComposer', () => {
  const platformDocuments = {
    list: jest.fn(),
    read: jest.fn().mockResolvedValue(Buffer.from('ley')),
  };
  const tenantDocuments = {
    list: jest.fn(),
    read: jest.fn().mockResolvedValue(Buffer.from('reglamento')),
  };
  let registry: ProcessContextRegistry;
  let composer: AgentContextComposer;

  beforeEach(() => {
    jest.clearAllMocks();
    platformDocuments.list.mockResolvedValue([LAW]);
    tenantDocuments.list.mockResolvedValue([REGULATION]);
    registry = new ProcessContextRegistry();
    composer = new AgentContextComposer(
      platformDocuments as unknown as PlatformDocumentsService,
      tenantDocuments as unknown as TenantDocumentsService,
      registry,
    );
  });

  it('ordena las capas de lo general a lo específico', async () => {
    const source = new AbsenceSanctionSource();
    registry.register(source);

    const { layers } = await composer.compose({
      tenantId: TENANT_ID,
      process: { kind: source.kind, referenceId: 'expediente-1' },
    });

    expect(layers.map(({ scope }) => scope)).toEqual([
      ContextLayerScope.Platform,
      ContextLayerScope.Tenant,
      ContextLayerScope.Process,
    ]);
    expect(layers[2].title).toBe('Sancionatorio por inasistencia');
    expect(source.loadDocuments).toHaveBeenCalledWith(
      TENANT_ID,
      'expediente-1',
    );
    expect(tenantDocuments.list).toHaveBeenCalledWith(TENANT_ID);
  });

  it('lee el binario de cada documento solo cuando se pide', async () => {
    const { layers } = await composer.compose({ tenantId: TENANT_ID });

    expect(platformDocuments.read).not.toHaveBeenCalled();
    await expect(layers[0].documents[0].read()).resolves.toEqual(
      Buffer.from('ley'),
    );
    expect(platformDocuments.read).toHaveBeenCalledWith(LAW);
    expect(layers[1].documents[0]).toMatchObject({
      name: 'Reglamento del conjunto',
      fileName: 'reglamento.pdf',
    });
  });

  it('omite las capas sin documentos', async () => {
    platformDocuments.list.mockResolvedValue([]);

    const { layers } = await composer.compose({ tenantId: TENANT_ID });

    expect(layers.map(({ scope }) => scope)).toEqual([
      ContextLayerScope.Tenant,
    ]);
  });

  it('falla si el proceso no tiene fuente registrada', async () => {
    await expect(
      composer.compose({
        tenantId: TENANT_ID,
        process: { kind: 'DESCONOCIDO', referenceId: 'x' },
      }),
    ).rejects.toThrow(UnknownProcessContextError);
  });
});

describe('ProcessContextRegistry', () => {
  it('no admite dos fuentes para el mismo proceso', () => {
    const registry = new ProcessContextRegistry();
    registry.register(new AbsenceSanctionSource());

    expect(() => registry.register(new AbsenceSanctionSource())).toThrow(
      'Ya hay una fuente',
    );
  });
});
