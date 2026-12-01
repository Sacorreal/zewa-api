import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { StorageService } from '../../shared/storage';
import { countPdfPages, InvalidPdfError } from '../../utils/pdf';
import type { AuditAction } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AssembliesQueryService } from './assemblies-query.service';
import type { UploadTargetView } from './assemblies.views';
import { AssemblyAudit, assertOpen, startLoading } from './assembly-lifecycle';
import {
  type AssemblyUpload,
  AssemblyUploadStatus,
  isUploaded,
} from './entities/assembly-upload.entity';
import { AssemblyStatus, type Assembly } from './entities/assembly.entity';

const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

/** Tabla concreta de la subida (`AssemblyDocument` o `AssemblyProxy`). */
export type UploadEntity = new () => AssemblyUpload;

export interface DeclaredFile {
  fileName: string;
  contentType?: string;
  sizeBytes: number;
}

/** Columnas comunes que se completan al reservar la subida. */
export type UploadBase = Pick<
  AssemblyUpload,
  | 'tenantId'
  | 'assemblyId'
  | 'storageKey'
  | 'fileName'
  | 'contentType'
  | 'sizeBytes'
  | 'uploadedById'
>;

export interface ReserveOptions {
  /** Valida las reglas propias con la asamblea bloqueada y crea la fila pendiente. */
  build: (
    manager: EntityManager,
    assembly: Assembly,
    base: UploadBase,
  ) => Promise<AssemblyUpload>;
}

export interface ConfirmOptions {
  /** Los poderes, además, deben ser PDF legibles. */
  requirePdf: boolean;
  /** Reglas propias que se revalidan con la asamblea bloqueada. */
  assertAddable: (manager: EntityManager, assembly: Assembly) => Promise<void>;
  action: AuditAction;
  auditValues: Record<string, unknown>;
}

/**
 * Flujo de subida directa del expediente, común a documentos y poderes:
 * reservar (fila `PENDING` + URL prefirmada) → `PUT` del navegador →
 * confirmar (verificar en el storage y marcar `UPLOADED`).
 */
@Injectable()
export class AssemblyUploads {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly queries: AssembliesQueryService,
    private readonly audit: AssemblyAudit,
  ) {}

  async reserve(
    tenantId: string,
    assemblyId: string,
    file: DeclaredFile,
    actor: AuditActor,
    { build }: ReserveOptions,
  ): Promise<UploadTargetView> {
    const contentType = file.contentType?.trim() || DEFAULT_CONTENT_TYPE;

    return this.dataSource.transaction(async (manager) => {
      const assembly = await this.queries.findOrFail(
        tenantId,
        assemblyId,
        manager,
        true,
      );
      assertOpen(assembly);
      const target = await this.storage.createUploadTarget({
        tenantId,
        category: 'assemblies',
        fileName: file.fileName,
        contentType,
      });
      const upload = await build(manager, assembly, {
        tenantId,
        assemblyId: assembly.id,
        storageKey: target.key,
        fileName: file.fileName,
        contentType,
        sizeBytes: file.sizeBytes,
        uploadedById: actor.actorUserId,
      });
      const saved = await manager.save(upload);
      return { id: saved.id, uploadUrl: target.uploadUrl, contentType };
    });
  }

  /**
   * Verifica que el archivo llegó al storage tal como se declaró y lo incorpora
   * al expediente. Idempotente: confirmar dos veces no hace nada.
   */
  async confirm(
    entity: UploadEntity,
    upload: AssemblyUpload,
    actor: AuditActor,
    options: ConfirmOptions,
  ): Promise<void> {
    if (isUploaded(upload)) return;
    await this.verifyStored(entity, upload, options.requirePdf);

    try {
      await this.dataSource.transaction(async (manager) => {
        const assembly = await this.queries.findOrFail(
          upload.tenantId,
          upload.assemblyId,
          manager,
          true,
        );
        assertOpen(assembly);
        await options.assertAddable(manager, assembly);

        await manager
          .getRepository(entity)
          .update(upload.id, { uploadStatus: AssemblyUploadStatus.Uploaded });
        const startsLoading = await startLoading(manager, assembly);
        await this.audit.record(manager, actor, assembly, {
          action: options.action,
          newValues: {
            ...options.auditValues,
            fileName: upload.fileName,
            sizeBytes: upload.sizeBytes,
            ...(startsLoading ? { status: AssemblyStatus.InProgress } : {}),
          },
        });
      });
    } catch (error) {
      if (error instanceof ConflictException) {
        await this.discard(entity, upload);
      }
      throw error;
    }
  }

  /** Solo una subida sin verificar se puede retirar; lo verificado es de solo lectura. */
  async cancelPending(
    entity: UploadEntity,
    upload: AssemblyUpload,
    message: string,
  ): Promise<void> {
    if (isUploaded(upload)) throw new ConflictException(message);
    await this.discard(entity, upload);
  }

  /** Retira una subida pendiente: la fila y, después, el archivo. */
  async discard(entity: UploadEntity, upload: AssemblyUpload): Promise<void> {
    await this.dataSource
      .getRepository(entity)
      .delete({ id: upload.id, uploadStatus: AssemblyUploadStatus.Pending });
    await this.storage.removeQuietly(upload.tenantId, upload.storageKey);
  }

  private async verifyStored(
    entity: UploadEntity,
    upload: AssemblyUpload,
    requirePdf: boolean,
  ): Promise<void> {
    const stored = await this.storage.stat(upload.tenantId, upload.storageKey);
    if (!stored) {
      throw new ConflictException(
        'El archivo todavía no se ha subido. Vuelve a intentarlo.',
      );
    }
    try {
      if (stored.size !== upload.sizeBytes) {
        throw new BadRequestException(
          'El archivo recibido no coincide con el declarado. Súbelo de nuevo.',
        );
      }
      if (requirePdf) await this.assertReadablePdf(upload);
    } catch (error) {
      await this.discard(entity, upload);
      throw error;
    }
  }

  private assertReadablePdf(upload: AssemblyUpload): Promise<number> {
    return translateInvalidPdf(async () =>
      countPdfPages({
        fileName: upload.fileName,
        content: await this.storage.read(upload.tenantId, upload.storageKey),
      }),
    );
  }
}

export async function translateInvalidPdf<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof InvalidPdfError) {
      throw new BadRequestException(error.message);
    }
    throw error;
  }
}
