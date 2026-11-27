import { Injectable } from '@nestjs/common';
import { TenantDocumentsService } from '../../tenants/tenant-documents.service';
import { PlatformDocumentsService } from '../platform-documents.service';
import {
  type AgentContext,
  type AgentContextRequest,
  type ContextLayer,
  ContextLayerScope,
  type ProcessContextRequest,
  toContextDocumentRefs,
} from './agent-context.types';
import { ProcessContextRegistry } from './process-context.registry';

const PLATFORM_LAYER_TITLE = 'Contexto ZEWA';
const TENANT_LAYER_TITLE = 'Contexto del conjunto';

/**
 * Arma el marco documental que consume el agente de IA, de lo general a lo
 * específico: plataforma (p. ej. Ley 675 de 2001) → conjunto (reglamento) →
 * proceso (p. ej. el acta de la asamblea). Omite las capas sin documentos.
 */
@Injectable()
export class AgentContextComposer {
  constructor(
    private readonly platformDocuments: PlatformDocumentsService,
    private readonly tenantDocuments: TenantDocumentsService,
    private readonly processes: ProcessContextRegistry,
  ) {}

  async compose({
    tenantId,
    process,
  }: AgentContextRequest): Promise<AgentContext> {
    const layers = await Promise.all([
      this.platformLayer(),
      this.tenantLayer(tenantId),
      process ? this.processLayer(tenantId, process) : null,
    ]);
    return {
      layers: layers.filter(
        (layer): layer is ContextLayer =>
          layer !== null && layer.documents.length > 0,
      ),
    };
  }

  private async platformLayer(): Promise<ContextLayer> {
    const documents = await this.platformDocuments.list();
    return {
      scope: ContextLayerScope.Platform,
      title: PLATFORM_LAYER_TITLE,
      documents: toContextDocumentRefs(documents, (document) =>
        this.platformDocuments.read(document),
      ),
    };
  }

  private async tenantLayer(tenantId: string): Promise<ContextLayer> {
    const documents = await this.tenantDocuments.list(tenantId);
    return {
      scope: ContextLayerScope.Tenant,
      title: TENANT_LAYER_TITLE,
      documents: toContextDocumentRefs(documents, (document) =>
        this.tenantDocuments.read(document),
      ),
    };
  }

  private async processLayer(
    tenantId: string,
    { kind, referenceId }: ProcessContextRequest,
  ): Promise<ContextLayer> {
    const source = this.processes.resolve(kind);
    return {
      scope: ContextLayerScope.Process,
      title: source.title,
      documents: await source.loadDocuments(tenantId, referenceId),
    };
  }
}
