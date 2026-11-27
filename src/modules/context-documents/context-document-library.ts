import { BadRequestException, NotFoundException } from '@nestjs/common';
import type {
  DataSource,
  DeepPartial,
  EntityManager,
  EntityTarget,
  FindOptionsWhere,
} from 'typeorm';
import type { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import type { AuditService } from '../audit/audit.service';
import {
  type ContextDocumentChanges,
  type ContextDocumentRecord,
  type ContextDocumentView,
  contextDocumentAuditValues,
  toContextDocumentView,
  type UploadedContextDocument,
} from './context-document';
import type { NamedDocument, ValidatedDocumentFile } from './document-file';
import type { DocumentFileStore } from './document-file-store';

export interface ContextDocumentAuditConfig {
  entityType: AuditEntityType;
  added: AuditAction;
  updated: AuditAction;
  removed: AuditAction;
}

/** Dueño de la biblioteca: un conjunto (`{ tenantId }`) o la plataforma (`{}`). */
export interface ContextDocumentLibraryConfig<E extends ContextDocumentRecord> {
  entity: EntityTarget<E>;
  owner: Partial<E>;
  /** `tenant_id` de la auditoría; `null` para la plataforma. */
  auditTenantId: string | null;
  audit: ContextDocumentAuditConfig;
  files: DocumentFileStore;
}

const NOTHING_TO_CHANGE =
  'Indica el nuevo nombre o adjunta el archivo que reemplaza al actual.';

const storageKeysOf = (uploaded: readonly UploadedContextDocument[]) =>
  uploaded.map(({ storageKey }) => storageKey);

/**
 * CRUD de los documentos de contexto de un dueño. Los archivos se suben antes
 * de la transacción y se borran si esta falla; los que dejan de usarse (al
 * eliminar o reemplazar) se borran tras el commit.
 */
export class ContextDocumentLibrary<E extends ContextDocumentRecord> {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
    private readonly config: ContextDocumentLibraryConfig<E>,
  ) {}

  list(): Promise<E[]> {
    return this.dataSource.getRepository(this.config.entity).find({
      where: this.ownerWhere(),
      order: { createdAt: 'ASC', id: 'ASC' } as never,
    });
  }

  async listViews(): Promise<ContextDocumentView[]> {
    const documents = await this.list();
    return Promise.all(documents.map((document) => this.toView(document)));
  }

  read(document: ContextDocumentRecord): Promise<Buffer> {
    return this.config.files.read(document.storageKey);
  }

  /** Sube en orden; si uno falla, borra los que ya subió. */
  async uploadAll(
    documents: readonly NamedDocument[],
  ): Promise<UploadedContextDocument[]> {
    const uploaded: UploadedContextDocument[] = [];
    try {
      for (const { name, ...file } of documents) {
        uploaded.push({ name, ...(await this.uploadFile(file)) });
      }
      return uploaded;
    } catch (error) {
      await this.config.files.removeAllQuietly(storageKeysOf(uploaded));
      throw error;
    }
  }

  withUploadRollback<T>(
    uploaded: readonly UploadedContextDocument[],
    operation: () => Promise<T>,
  ): Promise<T> {
    return this.config.files.withUploadRollback(
      storageKeysOf(uploaded),
      operation,
    );
  }

  /** Registra los documentos subidos (dentro de la transacción del llamador). */
  registerAll(
    uploaded: readonly UploadedContextDocument[],
    uploadedById: string,
    manager: EntityManager,
  ): Promise<E[]> {
    const repository = manager.getRepository(this.config.entity);
    return repository.save(
      uploaded.map((document) =>
        repository.create({
          ...this.config.owner,
          ...document,
          uploadedById,
        } as DeepPartial<E>),
      ),
    );
  }

  async add(
    document: NamedDocument,
    actor: AuditActor,
  ): Promise<ContextDocumentView> {
    const uploaded = await this.uploadAll([document]);

    const [saved] = await this.withUploadRollback(uploaded, () =>
      this.dataSource.transaction(async (manager) => {
        const registered = await this.registerAll(
          uploaded,
          actor.actorUserId,
          manager,
        );
        await this.recordAudit(
          this.config.audit.added,
          { previous: null, next: registered[0] },
          actor,
          manager,
        );
        return registered;
      }),
    );
    return this.toView(saved);
  }

  async update(
    documentId: string,
    { name, file }: ContextDocumentChanges,
    actor: AuditActor,
  ): Promise<ContextDocumentView> {
    if (name === undefined && !file) {
      throw new BadRequestException(NOTHING_TO_CHANGE);
    }
    const current = await this.findOrFail(documentId);
    const replacement = file ? await this.uploadFile(file) : null;
    const replacementKeys = replacement ? [replacement.storageKey] : [];

    const updated = await this.config.files.withUploadRollback(
      replacementKeys,
      () =>
        this.dataSource.transaction(async (manager) => {
          const next = await manager.getRepository(this.config.entity).save({
            ...current,
            ...(name === undefined ? {} : { name }),
            ...replacement,
          } as DeepPartial<E>);
          const merged = { ...current, ...next };
          await this.recordAudit(
            this.config.audit.updated,
            { previous: current, next: merged },
            actor,
            manager,
          );
          return merged;
        }),
    );

    if (replacement) await this.config.files.removeQuietly(current.storageKey);
    return this.toView(updated);
  }

  async remove(documentId: string, actor: AuditActor): Promise<void> {
    const document = await this.findOrFail(documentId);

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(this.config.entity).delete(document.id);
      await this.recordAudit(
        this.config.audit.removed,
        { previous: document, next: null },
        actor,
        manager,
      );
    });
    await this.config.files.removeQuietly(document.storageKey);
  }

  async toView(document: E): Promise<ContextDocumentView> {
    return toContextDocumentView(
      document,
      await this.config.files.accessUrl(document.storageKey),
    );
  }

  private async findOrFail(documentId: string): Promise<E> {
    const document = await this.dataSource
      .getRepository(this.config.entity)
      .findOneBy({
        ...this.ownerWhere(),
        id: documentId,
      });
    if (!document) throw new NotFoundException('El documento no existe.');
    return document;
  }

  private async uploadFile(
    file: ValidatedDocumentFile,
  ): Promise<Omit<UploadedContextDocument, 'name'>> {
    const { key, size } = await this.config.files.upload(file);
    return {
      storageKey: key,
      fileName: file.fileName,
      contentType: file.contentType,
      sizeBytes: size,
    };
  }

  private ownerWhere(): FindOptionsWhere<E> {
    return { ...this.config.owner } as FindOptionsWhere<E>;
  }

  private recordAudit(
    action: AuditAction,
    values: { previous: E; next: E | null } | { previous: null; next: E },
    actor: AuditActor,
    manager: EntityManager,
  ): Promise<void> {
    return this.auditService.record(
      {
        actorUserId: actor.actorUserId,
        tenantId: this.config.auditTenantId,
        action,
        entityType: this.config.audit.entityType,
        entityId: (values.next ?? values.previous)?.id,
        previousValues: values.previous
          ? contextDocumentAuditValues(values.previous)
          : null,
        newValues: values.next ? contextDocumentAuditValues(values.next) : null,
        meta: actor.meta,
      },
      manager,
    );
  }
}
