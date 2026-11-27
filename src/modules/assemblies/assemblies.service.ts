import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { countPdfPages, InvalidPdfError, mergePdfs } from '../../utils/pdf';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import {
  assertCanAdd,
  missingRequired,
  PROXIES_MERGED_LABEL,
} from './assembly-document-rules';
import { AssembliesQueryService, isUploaded } from './assemblies-query.service';
import type {
  AssemblyDetailView,
  DocumentUploadTargetView,
} from './assemblies.views';
import type { AssemblyDto, RequestDocumentUploadDto } from './dto/assembly.dto';
import {
  AssemblyDocument,
  AssemblyDocumentType,
  AssemblyUploadStatus,
} from './entities/assembly-document.entity';
import { Assembly, AssemblyStatus } from './entities/assembly.entity';

const DEFAULT_CONTENT_TYPE = 'application/octet-stream';
const PDF_CONTENT_TYPE = 'application/pdf';
const MERGED_PROXIES_FILE_NAME = 'poderes-unificados.pdf';
const DOCUMENT_NOT_FOUND = 'El documento no existe.';
const CLOSED_MESSAGE = 'El expediente de la asamblea está cerrado.';

/** Habilita en el trigger de BD el reemplazo de los poderes al cerrar. */
const ALLOW_CLOSING_SQL = `SELECT set_config('zewa.assembly_closing', 'on', true)`;

type AuditEntry = Pick<
  Parameters<AuditService['record']>[0],
  'action' | 'previousValues' | 'newValues'
>;

/**
 * Ciclo de vida del expediente: borrador → en carga → cerrado. Los documentos
 * suben directo del navegador al storage; aquí se reservan, verifican y sellan.
 */
@Injectable()
export class AssembliesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly queries: AssembliesQueryService,
  ) {}

  async create(
    tenantId: string,
    dto: AssemblyDto,
    actor: AuditActor,
  ): Promise<AssemblyDetailView> {
    const assembly = await this.dataSource.transaction(async (manager) => {
      const number = await nextAssemblyNumber(manager, tenantId);
      const repository = manager.getRepository(Assembly);
      const created = await repository.save(
        repository.create({
          tenantId,
          number,
          type: dto.type,
          heldOn: dto.heldOn,
          createdById: actor.actorUserId,
        }),
      );
      await this.record(manager, actor, created, {
        action: AuditAction.AssemblyCreated,
        newValues: { number, type: dto.type, heldOn: dto.heldOn },
      });
      return created;
    });
    return this.queries.detail(tenantId, assembly.id);
  }

  async update(
    tenantId: string,
    id: string,
    dto: AssemblyDto,
    actor: AuditActor,
  ): Promise<AssemblyDetailView> {
    await this.dataSource.transaction(async (manager) => {
      const assembly = await this.queries.findOrFail(
        tenantId,
        id,
        manager,
        true,
      );
      if (assembly.status !== AssemblyStatus.Draft) {
        throw new ConflictException(
          'La fecha y el tipo solo se pueden modificar mientras la asamblea está en borrador.',
        );
      }
      await manager
        .getRepository(Assembly)
        .update(assembly.id, { type: dto.type, heldOn: dto.heldOn });
      await this.record(manager, actor, assembly, {
        action: AuditAction.AssemblyUpdated,
        previousValues: { type: assembly.type, heldOn: assembly.heldOn },
        newValues: { type: dto.type, heldOn: dto.heldOn },
      });
    });
    return this.queries.detail(tenantId, id);
  }

  /** Reserva el documento (pendiente) y entrega la URL para subirlo directo al storage. */
  async requestUpload(
    tenantId: string,
    id: string,
    dto: RequestDocumentUploadDto,
    actor: AuditActor,
  ): Promise<DocumentUploadTargetView> {
    const contentType = dto.contentType?.trim() || DEFAULT_CONTENT_TYPE;

    return this.dataSource.transaction(async (manager) => {
      const assembly = await this.queries.findOrFail(
        tenantId,
        id,
        manager,
        true,
      );
      assertOpen(assembly);
      const name = assertCanAdd(
        dto.type,
        await uploadedTypes(manager, assembly.id),
        { ...dto, contentType },
      );

      const target = await this.storage.createUploadTarget({
        tenantId,
        category: 'assemblies',
        fileName: dto.fileName,
        contentType,
      });
      const repository = manager.getRepository(AssemblyDocument);
      const document = await repository.save(
        repository.create({
          tenantId,
          assemblyId: assembly.id,
          type: dto.type,
          name,
          storageKey: target.key,
          fileName: dto.fileName,
          contentType,
          sizeBytes: dto.sizeBytes,
          uploadedById: actor.actorUserId,
        }),
      );
      return {
        documentId: document.id,
        uploadUrl: target.uploadUrl,
        contentType,
      };
    });
  }

  /**
   * Verifica que el archivo llegó al storage tal como se declaró y lo incorpora
   * al expediente. El primer documento pasa la asamblea a «en carga».
   */
  async confirmUpload(
    tenantId: string,
    id: string,
    documentId: string,
    actor: AuditActor,
  ): Promise<AssemblyDetailView> {
    const document = await this.findDocumentOrFail(tenantId, id, documentId);
    if (isUploaded(document)) return this.queries.detail(tenantId, id);

    const stored = await this.storage.stat(tenantId, document.storageKey);
    if (!stored) {
      throw new ConflictException(
        'El archivo todavía no se ha subido. Vuelve a intentarlo.',
      );
    }
    if (stored.size !== document.sizeBytes) {
      await this.discard(tenantId, document);
      throw new BadRequestException(
        'El archivo recibido no coincide con el declarado. Súbelo de nuevo.',
      );
    }
    if (document.type === AssemblyDocumentType.Proxy) {
      await this.assertReadablePdf(tenantId, document);
    }

    try {
      await this.dataSource.transaction(async (manager) => {
        const assembly = await this.queries.findOrFail(
          tenantId,
          id,
          manager,
          true,
        );
        assertOpen(assembly);
        assertCanAdd(document.type, await uploadedTypes(manager, assembly.id), {
          ...document,
        });

        await manager
          .getRepository(AssemblyDocument)
          .update(document.id, { uploadStatus: AssemblyUploadStatus.Uploaded });
        const startsLoading = assembly.status === AssemblyStatus.Draft;
        if (startsLoading) {
          await manager
            .getRepository(Assembly)
            .update(assembly.id, { status: AssemblyStatus.InProgress });
        }
        await this.record(manager, actor, assembly, {
          action: AuditAction.AssemblyDocumentAdded,
          newValues: {
            documentId: document.id,
            type: document.type,
            name: document.name,
            fileName: document.fileName,
            sizeBytes: document.sizeBytes,
            ...(startsLoading ? { status: AssemblyStatus.InProgress } : {}),
          },
        });
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        await this.discard(tenantId, document);
      }
      throw error;
    }
    return this.queries.detail(tenantId, id);
  }

  /** Solo una subida sin verificar se puede retirar; los documentos del expediente no. */
  async cancelPendingUpload(
    tenantId: string,
    id: string,
    documentId: string,
  ): Promise<void> {
    const document = await this.findDocumentOrFail(tenantId, id, documentId);
    if (isUploaded(document)) {
      throw new ConflictException(
        'Los documentos del expediente no se pueden eliminar.',
      );
    }
    await this.discard(tenantId, document);
  }

  /**
   * Sella el expediente: exige los obligatorios, descarta subidas pendientes y
   * reemplaza los poderes por un único PDF unificado.
   */
  async close(
    tenantId: string,
    id: string,
    actor: AuditActor,
  ): Promise<AssemblyDetailView> {
    const assembly = await this.queries.findOrFail(tenantId, id);
    assertClosable(assembly);
    const documents = await this.dataSource
      .getRepository(AssemblyDocument)
      .find({
        where: { assemblyId: id },
        order: { createdAt: 'ASC', id: 'ASC' },
      });
    const uploaded = documents.filter(isUploaded);
    assertNothingMissing(uploaded);

    const proxies = uploaded.filter(
      ({ type }) => type === AssemblyDocumentType.Proxy,
    );
    const pending = documents.filter((document) => !isUploaded(document));
    const merged = await this.mergeProxies(tenantId, proxies);

    await this.storage.withUploadRollback(
      tenantId,
      merged ? [merged.key] : [],
      () =>
        this.dataSource.transaction(async (manager) => {
          const locked = await this.queries.findOrFail(
            tenantId,
            id,
            manager,
            true,
          );
          assertClosable(locked);
          await assertProxiesUnchanged(manager, id, proxies);
          await manager.query(ALLOW_CLOSING_SQL);

          const repository = manager.getRepository(AssemblyDocument);
          const replaced = [...pending, ...proxies].map(({ id }) => id);
          if (replaced.length > 0)
            await repository.delete({ id: In(replaced) });
          if (merged) {
            await repository.save(
              repository.create({
                tenantId,
                assemblyId: id,
                type: AssemblyDocumentType.ProxiesMerged,
                name: PROXIES_MERGED_LABEL,
                storageKey: merged.key,
                fileName: MERGED_PROXIES_FILE_NAME,
                contentType: PDF_CONTENT_TYPE,
                sizeBytes: merged.size,
                uploadStatus: AssemblyUploadStatus.Uploaded,
                uploadedById: actor.actorUserId,
              }),
            );
          }
          await manager.getRepository(Assembly).update(id, {
            status: AssemblyStatus.Closed,
            closedAt: new Date(),
            closedById: actor.actorUserId,
          });
          await this.record(manager, actor, locked, {
            action: AuditAction.AssemblyClosed,
            newValues: {
              status: AssemblyStatus.Closed,
              documentCount:
                uploaded.length - proxies.length + (merged ? 1 : 0),
              proxiesMerged: proxies.length,
            },
          });
        }),
    );

    await this.storage.removeAllQuietly(
      tenantId,
      [...proxies, ...pending].map(({ storageKey }) => storageKey),
    );
    return this.queries.detail(tenantId, id);
  }

  private async mergeProxies(
    tenantId: string,
    proxies: readonly AssemblyDocument[],
  ): Promise<{ key: string; size: number } | null> {
    if (proxies.length === 0) return null;

    const sources = await Promise.all(
      proxies.map(async ({ fileName, storageKey }) => ({
        fileName,
        content: await this.storage.read(tenantId, storageKey),
      })),
    );
    const body = await translateInvalidPdf(() => mergePdfs(sources));
    const stored = await this.storage.upload({
      tenantId,
      category: 'assemblies',
      fileName: MERGED_PROXIES_FILE_NAME,
      body,
      contentType: PDF_CONTENT_TYPE,
      visibility: 'private',
    });
    return { key: stored.key, size: stored.size };
  }

  private async assertReadablePdf(
    tenantId: string,
    document: AssemblyDocument,
  ): Promise<void> {
    try {
      await translateInvalidPdf(async () =>
        countPdfPages({
          fileName: document.fileName,
          content: await this.storage.read(tenantId, document.storageKey),
        }),
      );
    } catch (error) {
      await this.discard(tenantId, document);
      throw error;
    }
  }

  private async findDocumentOrFail(
    tenantId: string,
    assemblyId: string,
    documentId: string,
  ): Promise<AssemblyDocument> {
    const document = await this.dataSource
      .getRepository(AssemblyDocument)
      .findOneBy({ tenantId, assemblyId, id: documentId });
    if (!document) throw new NotFoundException(DOCUMENT_NOT_FOUND);
    return document;
  }

  /** Retira una subida pendiente: la fila y, después, el archivo. */
  private async discard(
    tenantId: string,
    document: AssemblyDocument,
  ): Promise<void> {
    await this.dataSource
      .getRepository(AssemblyDocument)
      .delete({ id: document.id, uploadStatus: AssemblyUploadStatus.Pending });
    await this.storage.removeQuietly(tenantId, document.storageKey);
  }

  private record(
    manager: EntityManager,
    { actorUserId, meta }: AuditActor,
    assembly: Assembly,
    entry: AuditEntry,
  ): Promise<void> {
    return this.audit.record(
      {
        actorUserId,
        tenantId: assembly.tenantId,
        entityType: AuditEntityType.Assembly,
        entityId: assembly.id,
        meta,
        ...entry,
      },
      manager,
    );
  }
}

/** Consecutivo por conjunto; el bloqueo de la fila del tenant serializa las altas. */
async function nextAssemblyNumber(
  manager: EntityManager,
  tenantId: string,
): Promise<number> {
  await manager.query('SELECT id FROM tenants WHERE id = $1 FOR UPDATE', [
    tenantId,
  ]);
  const row = await manager
    .getRepository(Assembly)
    .createQueryBuilder('assembly')
    .select('COALESCE(MAX(assembly.number), 0) + 1', 'next')
    .where('assembly.tenantId = :tenantId', { tenantId })
    .getRawOne<{ next: number }>();
  return Number(row?.next ?? 1);
}

async function uploadedTypes(
  manager: EntityManager,
  assemblyId: string,
): Promise<AssemblyDocumentType[]> {
  const documents = await manager.getRepository(AssemblyDocument).find({
    select: { type: true },
    where: { assemblyId, uploadStatus: AssemblyUploadStatus.Uploaded },
  });
  return documents.map(({ type }) => type);
}

function assertOpen(assembly: Assembly): void {
  if (assembly.status === AssemblyStatus.Closed) {
    throw new ConflictException(CLOSED_MESSAGE);
  }
}

function assertClosable(assembly: Assembly): void {
  assertOpen(assembly);
  if (assembly.status === AssemblyStatus.Draft) {
    throw new ConflictException(
      'Carga los documentos de la asamblea antes de cerrar el expediente.',
    );
  }
}

function assertNothingMissing(uploaded: readonly AssemblyDocument[]): void {
  const missing = missingRequired(uploaded.map(({ type }) => type));
  if (missing.length > 0) {
    throw new ConflictException([
      'Faltan documentos obligatorios para cerrar el expediente.',
      ...missing.map((label) => `Falta: ${label}.`),
    ]);
  }
}

/** Si alguien agregó un poder mientras se unificaban, el PDF ya no está completo. */
async function assertProxiesUnchanged(
  manager: EntityManager,
  assemblyId: string,
  merged: readonly AssemblyDocument[],
): Promise<void> {
  const current = await manager.getRepository(AssemblyDocument).count({
    where: {
      assemblyId,
      type: AssemblyDocumentType.Proxy,
      uploadStatus: AssemblyUploadStatus.Uploaded,
    },
  });
  if (current !== merged.length) {
    throw new ConflictException(
      'Se agregaron poderes mientras se cerraba el expediente. Vuelve a intentarlo.',
    );
  }
}

async function translateInvalidPdf<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof InvalidPdfError) {
      throw new BadRequestException(error.message);
    }
    throw error;
  }
}
