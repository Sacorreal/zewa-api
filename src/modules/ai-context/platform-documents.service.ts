import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PlatformStorageService } from '../../shared/storage';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type {
  ContextDocumentChanges,
  ContextDocumentView,
} from '../context-documents/context-document';
import { ContextDocumentLibrary } from '../context-documents/context-document-library';
import type { NamedDocument } from '../context-documents/document-file';
import { platformDocumentFiles } from '../context-documents/document-file-store';
import { PlatformDocument } from './entities/platform-document.entity';

/**
 * Contexto documental global de ZEWA (leyes, decretos, guías) que el agente
 * de IA consulta para todos los conjuntos. Solo lo administra el SUPERADMIN;
 * los archivos viven privados en `platform/documents/`.
 */
@Injectable()
export class PlatformDocumentsService {
  private readonly library: ContextDocumentLibrary<PlatformDocument>;

  constructor(
    dataSource: DataSource,
    storage: PlatformStorageService,
    audit: AuditService,
  ) {
    this.library = new ContextDocumentLibrary(dataSource, audit, {
      entity: PlatformDocument,
      owner: {},
      auditTenantId: null,
      audit: {
        entityType: AuditEntityType.PlatformDocument,
        added: AuditAction.PlatformDocumentAdded,
        updated: AuditAction.PlatformDocumentUpdated,
        removed: AuditAction.PlatformDocumentRemoved,
      },
      files: platformDocumentFiles(storage),
    });
  }

  listViews(): Promise<ContextDocumentView[]> {
    return this.library.listViews();
  }

  list(): Promise<PlatformDocument[]> {
    return this.library.list();
  }

  read(document: PlatformDocument): Promise<Buffer> {
    return this.library.read(document);
  }

  add(
    document: NamedDocument,
    actor: AuditActor,
  ): Promise<ContextDocumentView> {
    return this.library.add(document, actor);
  }

  update(
    documentId: string,
    changes: ContextDocumentChanges,
    actor: AuditActor,
  ): Promise<ContextDocumentView> {
    return this.library.update(documentId, changes, actor);
  }

  remove(documentId: string, actor: AuditActor): Promise<void> {
    return this.library.remove(documentId, actor);
  }
}
