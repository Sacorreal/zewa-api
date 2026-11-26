import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { TenantDocument } from './entities/tenant-document.entity';
import type { NamedDocument } from './tenant-document-file';

/** Archivo ya subido al storage, pendiente de registrarse en BD. */
export interface UploadedTenantDocument {
  tenantId: string;
  name: string;
  storageKey: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface TenantDocumentView {
  id: string;
  name: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: Date;
  /** URL prefirmada de lectura (temporal). */
  url: string;
}

const storageKeysOf = (uploaded: readonly UploadedTenantDocument[]) =>
  uploaded.map(({ storageKey }) => storageKey);

/**
 * Documentos de contexto del conjunto para el agente de IA. Se guardan
 * privados en la categoría `documents`. Los archivos se suben antes de la
 * transacción y se borran si esta falla; al eliminar uno, el archivo se borra
 * tras el commit.
 */
@Injectable()
export class TenantDocumentsService {
  constructor(
    @InjectRepository(TenantDocument)
    private readonly documents: Repository<TenantDocument>,
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  /** Sube en orden; si uno falla, borra los que ya subió. */
  async uploadAll(
    tenantId: string,
    documents: readonly NamedDocument[],
  ): Promise<UploadedTenantDocument[]> {
    const uploaded: UploadedTenantDocument[] = [];
    try {
      for (const document of documents) {
        uploaded.push(await this.upload(tenantId, document));
      }
      return uploaded;
    } catch (error) {
      await this.storage.removeAllQuietly(tenantId, storageKeysOf(uploaded));
      throw error;
    }
  }

  withUploadRollback<T>(
    tenantId: string,
    uploaded: readonly UploadedTenantDocument[],
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.storage.withUploadRollback(
      tenantId,
      storageKeysOf(uploaded),
      operation,
    );
  }

  /** Registra los documentos subidos (dentro de la transacción del llamador). */
  registerAll(
    uploaded: readonly UploadedTenantDocument[],
    uploadedById: string,
    manager: EntityManager,
  ): Promise<TenantDocument[]> {
    const repository = manager.getRepository(TenantDocument);
    return repository.save(
      uploaded.map((document) =>
        repository.create({ ...document, uploadedById }),
      ),
    );
  }

  async add(
    tenantId: string,
    document: NamedDocument,
    actor: AuditActor,
  ): Promise<TenantDocumentView> {
    const uploaded = await this.uploadAll(tenantId, [document]);

    const [saved] = await this.withUploadRollback(tenantId, uploaded, () =>
      this.dataSource.transaction(async (manager) => {
        const registered = await this.registerAll(
          uploaded,
          actor.actorUserId,
          manager,
        );
        await this.recordAudit(
          AuditAction.TenantDocumentAdded,
          registered[0],
          actor,
          manager,
        );
        return registered;
      }),
    );
    return this.toView(saved);
  }

  async remove(
    tenantId: string,
    documentId: string,
    actor: AuditActor,
  ): Promise<void> {
    const document = await this.documents.findOneBy({
      id: documentId,
      tenantId,
    });
    if (!document) throw new NotFoundException('El documento no existe.');

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(TenantDocument).delete(document.id);
      await this.recordAudit(
        AuditAction.TenantDocumentRemoved,
        document,
        actor,
        manager,
      );
    });
    await this.storage.removeQuietly(tenantId, document.storageKey);
  }

  async listViews(tenantId: string): Promise<TenantDocumentView[]> {
    const documents = await this.documents.find({
      where: { tenantId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return Promise.all(documents.map((document) => this.toView(document)));
  }

  private async upload(
    tenantId: string,
    { name, ...file }: NamedDocument,
  ): Promise<UploadedTenantDocument> {
    const { key, size } = await this.storage.upload({
      tenantId,
      category: 'documents',
      visibility: 'private',
      ...file,
    });
    return {
      tenantId,
      name,
      storageKey: key,
      fileName: file.fileName,
      contentType: file.contentType,
      sizeBytes: size,
    };
  }

  /** La key del storage no se audita. */
  private recordAudit(
    action: AuditAction,
    { id, tenantId, name, fileName, sizeBytes }: TenantDocument,
    actor: AuditActor,
    manager: EntityManager,
  ): Promise<void> {
    const values = { name, fileName, sizeBytes };
    const removed = action === AuditAction.TenantDocumentRemoved;
    return this.audit.record(
      {
        actorUserId: actor.actorUserId,
        tenantId,
        action,
        entityType: AuditEntityType.TenantDocument,
        entityId: id,
        previousValues: removed ? values : null,
        newValues: removed ? null : values,
        meta: actor.meta,
      },
      manager,
    );
  }

  private async toView(document: TenantDocument): Promise<TenantDocumentView> {
    return {
      id: document.id,
      name: document.name,
      fileName: document.fileName,
      contentType: document.contentType,
      sizeBytes: document.sizeBytes,
      uploadedAt: document.createdAt,
      url: await this.storage.getAccessUrl(
        document.tenantId,
        document.storageKey,
        'private',
      ),
    };
  }
}
