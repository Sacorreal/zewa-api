import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { mergePdfs } from '../../utils/pdf';
import { AuditAction } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AssembliesQueryService } from './assemblies-query.service';
import type { AssemblyDetailView, UploadTargetView } from './assemblies.views';
import {
  assertCanAdd,
  missingRequired,
  PROXIES_MERGED_LABEL,
} from './assembly-document-rules';
import { AssemblyAudit, assertClosable } from './assembly-lifecycle';
import { AssemblyUploads, type UploadEntity } from './assembly-uploads';
import { translateInvalidPdf } from '../../utils/files/readable-pdf';
import type { AssemblyDto, RequestDocumentUploadDto } from './dto/assembly.dto';
import {
  AssemblyDocument,
  AssemblyDocumentType,
} from './entities/assembly-document.entity';
import { AssemblyProxy } from './entities/assembly-proxy.entity';
import {
  AssemblyUploadStatus,
  isUploaded,
} from './entities/assembly-upload.entity';
import { Assembly, AssemblyStatus } from './entities/assembly.entity';

const PDF_CONTENT_TYPE = 'application/pdf';
const MERGED_PROXIES_FILE_NAME = 'poderes-unificados.pdf';
const DOCUMENT_NOT_FOUND = 'El documento no existe.';

/**
 * Ciclo de vida del expediente: borrador → en carga → cerrado. Los documentos
 * suben directo del navegador al storage; aquí se reservan, verifican y sellan.
 */
@Injectable()
export class AssembliesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly queries: AssembliesQueryService,
    private readonly uploads: AssemblyUploads,
    private readonly audit: AssemblyAudit,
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
      await this.audit.record(manager, actor, created, {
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
      await this.audit.record(manager, actor, assembly, {
        action: AuditAction.AssemblyUpdated,
        previousValues: { type: assembly.type, heldOn: assembly.heldOn },
        newValues: { type: dto.type, heldOn: dto.heldOn },
      });
    });
    return this.queries.detail(tenantId, id);
  }

  /** Reserva el documento (pendiente) y entrega la URL para subirlo directo al storage. */
  requestUpload(
    tenantId: string,
    id: string,
    dto: RequestDocumentUploadDto,
    actor: AuditActor,
  ): Promise<UploadTargetView> {
    return this.uploads.reserve(tenantId, id, dto, actor, {
      build: async (manager, assembly, base) => {
        const name = assertCanAdd(
          dto.type,
          await uploadedTypes(manager, assembly.id),
          { ...base, name: dto.name },
        );
        return manager
          .getRepository(AssemblyDocument)
          .create({ ...base, type: dto.type, name });
      },
    });
  }

  /** Verifica el archivo y lo incorpora; el primero pasa la asamblea a «en carga». */
  async confirmUpload(
    tenantId: string,
    id: string,
    documentId: string,
    actor: AuditActor,
  ): Promise<AssemblyDetailView> {
    const document = await this.findDocumentOrFail(tenantId, id, documentId);
    await this.uploads.confirm(AssemblyDocument, document, actor, {
      requirePdf: false,
      assertAddable: async (manager, assembly) => {
        assertCanAdd(
          document.type,
          await uploadedTypes(manager, assembly.id),
          document,
        );
      },
      action: AuditAction.AssemblyDocumentAdded,
      auditValues: {
        documentId: document.id,
        type: document.type,
        name: document.name,
      },
    });
    return this.queries.detail(tenantId, id);
  }

  async cancelPendingUpload(
    tenantId: string,
    id: string,
    documentId: string,
  ): Promise<void> {
    const document = await this.findDocumentOrFail(tenantId, id, documentId);
    await this.uploads.cancelPending(
      AssemblyDocument,
      document,
      'Los documentos del expediente no se pueden eliminar.',
    );
  }

  /**
   * Sella el expediente: exige los obligatorios, descarta subidas pendientes y
   * agrega un PDF que une los poderes, por agrupación y unidad. Los poderes
   * individuales se conservan.
   */
  async close(
    tenantId: string,
    id: string,
    actor: AuditActor,
  ): Promise<AssemblyDetailView> {
    const assembly = await this.queries.findOrFail(tenantId, id);
    assertClosable(assembly);
    const [documents, allProxies] = await Promise.all([
      this.dataSource
        .getRepository(AssemblyDocument)
        .findBy({ tenantId, assemblyId: id }),
      this.queries.proxiesOf(tenantId, id),
    ]);
    assertNothingMissing(documents.filter(isUploaded));

    const proxies = allProxies.filter(isUploaded);
    const pendingDocuments = documents.filter((item) => !isUploaded(item));
    const pendingProxies = allProxies.filter((item) => !isUploaded(item));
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

          await deleteByIds(manager, AssemblyDocument, pendingDocuments);
          await deleteByIds(manager, AssemblyProxy, pendingProxies);
          if (merged) {
            const repository = manager.getRepository(AssemblyDocument);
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
          await this.audit.record(manager, actor, locked, {
            action: AuditAction.AssemblyClosed,
            newValues: {
              status: AssemblyStatus.Closed,
              documentCount:
                documents.length - pendingDocuments.length + (merged ? 1 : 0),
              proxyCount: proxies.length,
            },
          });
        }),
    );

    await this.storage.removeAllQuietly(
      tenantId,
      [...pendingDocuments, ...pendingProxies].map(
        ({ storageKey }) => storageKey,
      ),
    );
    return this.queries.detail(tenantId, id);
  }

  private async mergeProxies(
    tenantId: string,
    proxies: readonly AssemblyProxy[],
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

async function deleteByIds(
  manager: EntityManager,
  entity: UploadEntity,
  rows: readonly { id: string }[],
): Promise<void> {
  if (rows.length === 0) return;
  await manager
    .getRepository(entity)
    .delete({ id: In(rows.map(({ id }) => id)) });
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
  merged: readonly AssemblyProxy[],
): Promise<void> {
  const current = await manager.getRepository(AssemblyProxy).count({
    where: { assemblyId, uploadStatus: AssemblyUploadStatus.Uploaded },
  });
  if (current !== merged.length) {
    throw new ConflictException(
      'Se registraron poderes mientras se cerraba el expediente. Vuelve a intentarlo.',
    );
  }
}
