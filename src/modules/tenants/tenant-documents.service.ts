import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type {
  ContextDocumentChanges,
  ContextDocumentView,
  UploadedContextDocument,
} from '../context-documents/context-document';
import { ContextDocumentLibrary } from '../context-documents/context-document-library';
import type { NamedDocument } from '../context-documents/document-file';
import { tenantDocumentFiles } from '../context-documents/document-file-store';
import { TenantDocument } from './entities/tenant-document.entity';

export type TenantDocumentView = ContextDocumentView;
export type UploadedTenantDocument = UploadedContextDocument;

const TENANT_DOCUMENT_AUDIT = {
  entityType: AuditEntityType.TenantDocument,
  added: AuditAction.TenantDocumentAdded,
  updated: AuditAction.TenantDocumentUpdated,
  removed: AuditAction.TenantDocumentRemoved,
} as const;

/**
 * Documentos de contexto del conjunto para el agente de IA, privados en la
 * categoría `documents` de su carpeta. Lo usan el panel global y el propio
 * conjunto; el `tenantId` siempre viene resuelto por el backend.
 */
@Injectable()
export class TenantDocumentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  uploadAll(
    tenantId: string,
    documents: readonly NamedDocument[],
  ): Promise<UploadedTenantDocument[]> {
    return this.libraryOf(tenantId).uploadAll(documents);
  }

  withUploadRollback<T>(
    tenantId: string,
    uploaded: readonly UploadedTenantDocument[],
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.libraryOf(tenantId).withUploadRollback(uploaded, operation);
  }

  /** Registra los documentos subidos (dentro de la transacción del llamador). */
  registerAll(
    tenantId: string,
    uploaded: readonly UploadedTenantDocument[],
    uploadedById: string,
    manager: EntityManager,
  ): Promise<TenantDocument[]> {
    return this.libraryOf(tenantId).registerAll(
      uploaded,
      uploadedById,
      manager,
    );
  }

  add(
    tenantId: string,
    document: NamedDocument,
    actor: AuditActor,
  ): Promise<TenantDocumentView> {
    return this.libraryOf(tenantId).add(document, actor);
  }

  update(
    tenantId: string,
    documentId: string,
    changes: ContextDocumentChanges,
    actor: AuditActor,
  ): Promise<TenantDocumentView> {
    return this.libraryOf(tenantId).update(documentId, changes, actor);
  }

  remove(
    tenantId: string,
    documentId: string,
    actor: AuditActor,
  ): Promise<void> {
    return this.libraryOf(tenantId).remove(documentId, actor);
  }

  listViews(tenantId: string): Promise<TenantDocumentView[]> {
    return this.libraryOf(tenantId).listViews();
  }

  /** Documentos del conjunto para armar el contexto del agente de IA. */
  list(tenantId: string): Promise<TenantDocument[]> {
    return this.libraryOf(tenantId).list();
  }

  read(document: TenantDocument): Promise<Buffer> {
    return this.libraryOf(document.tenantId).read(document);
  }

  private libraryOf(tenantId: string): ContextDocumentLibrary<TenantDocument> {
    return new ContextDocumentLibrary(this.dataSource, this.audit, {
      entity: TenantDocument,
      owner: { tenantId },
      auditTenantId: tenantId,
      audit: TENANT_DOCUMENT_AUDIT,
      files: tenantDocumentFiles(this.storage, tenantId),
    });
  }
}
