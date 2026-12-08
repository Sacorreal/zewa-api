import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  arrivedUploadSize,
  assertDeclaredSize,
  StorageService,
} from '../../shared/storage';
import {
  SANCTION_ATTACHMENT_LIMITS,
  SanctionAttachment,
  type SanctionAttachmentOrigin,
  SanctionUploadStatus,
} from './entities/sanction-attachment.entity';

/** Formatos de las pruebas y soportes: PDF o fotos. */
export const SANCTION_ATTACHMENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;

export interface DeclaredAttachment {
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface AttachmentTarget {
  id: string;
  uploadUrl: string;
  contentType: string;
}

export interface AttachmentScope {
  tenantId: string;
  processId: string;
  origin: SanctionAttachmentOrigin;
}

/**
 * Archivos del expediente con subida directa (reservar → `PUT` → confirmar).
 * Quien llama valida antes si el expediente admite archivos de ese origen.
 */
@Injectable()
export class SanctionAttachments {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
  ) {}

  async reserve(
    { tenantId, processId, origin }: AttachmentScope,
    file: DeclaredAttachment,
    uploadedById: string | null,
  ): Promise<AttachmentTarget> {
    assertSanctionFile(file);
    const repository = this.dataSource.getRepository(SanctionAttachment);
    const count = await repository.countBy({
      tenantId,
      sanctionProcessId: processId,
      origin,
    });
    if (count >= SANCTION_ATTACHMENT_LIMITS.perOrigin) {
      throw new ConflictException(
        `Se admiten como máximo ${SANCTION_ATTACHMENT_LIMITS.perOrigin} archivos en esta etapa.`,
      );
    }
    const target = await this.storage.createUploadTarget({
      tenantId,
      category: 'sanction-processes',
      fileName: file.fileName,
      contentType: file.contentType,
    });
    const saved = await repository.save(
      repository.create({
        tenantId,
        sanctionProcessId: processId,
        origin,
        storageKey: target.key,
        fileName: file.fileName,
        contentType: file.contentType,
        sizeBytes: file.sizeBytes,
        uploadedById,
      }),
    );
    return {
      id: saved.id,
      uploadUrl: target.uploadUrl,
      contentType: file.contentType,
    };
  }

  /** Verifica que el archivo llegó como se declaró. Idempotente. */
  async confirm(scope: AttachmentScope, attachmentId: string): Promise<void> {
    const attachment = await this.findInScope(scope, attachmentId);
    if (attachment.uploadStatus === SanctionUploadStatus.Uploaded) return;
    const declared = {
      tenantId: attachment.tenantId,
      storageKey: attachment.storageKey,
      sizeBytes: attachment.sizeBytes,
    };
    const size = await arrivedUploadSize(this.storage, declared);
    try {
      assertDeclaredSize(declared, size);
    } catch (error) {
      await this.discard(attachment);
      throw error;
    }
    await this.dataSource
      .getRepository(SanctionAttachment)
      .update(
        { id: attachment.id, tenantId: attachment.tenantId },
        { uploadStatus: SanctionUploadStatus.Uploaded },
      );
  }

  /** Cancela una subida reservada; una confirmada no se quita (409). */
  async cancel(scope: AttachmentScope, attachmentId: string): Promise<void> {
    const attachment = await this.findInScope(scope, attachmentId);
    if (attachment.uploadStatus === SanctionUploadStatus.Uploaded) {
      throw new ConflictException(
        'El archivo ya forma parte del expediente y no se puede quitar.',
      );
    }
    await this.discard(attachment);
  }

  /** Archivo confirmado del expediente y del origen pedido (400 si no). */
  async requireUploaded(
    manager: EntityManager,
    scope: AttachmentScope,
    attachmentId: string,
  ): Promise<SanctionAttachment> {
    const attachment = await manager
      .getRepository(SanctionAttachment)
      .findOneBy({
        id: attachmentId,
        tenantId: scope.tenantId,
        sanctionProcessId: scope.processId,
        origin: scope.origin,
        uploadStatus: SanctionUploadStatus.Uploaded,
      });
    if (!attachment) {
      throw new BadRequestException(
        'El soporte indicado no está cargado en el expediente.',
      );
    }
    return attachment;
  }

  uploadedOf(
    manager: EntityManager,
    { tenantId, processId, origin }: AttachmentScope,
  ): Promise<SanctionAttachment[]> {
    return manager.getRepository(SanctionAttachment).find({
      where: {
        tenantId,
        sanctionProcessId: processId,
        origin,
        uploadStatus: SanctionUploadStatus.Uploaded,
      },
      order: { createdAt: 'ASC' },
    });
  }

  /** Descarta las subidas que quedaron reservadas al cerrar una etapa. */
  async discardPending(
    manager: EntityManager,
    { tenantId, processId, origin }: AttachmentScope,
  ): Promise<string[]> {
    const pending = await manager.getRepository(SanctionAttachment).find({
      where: {
        tenantId,
        sanctionProcessId: processId,
        origin,
        uploadStatus: SanctionUploadStatus.Pending,
      },
    });
    if (pending.length) {
      await manager.getRepository(SanctionAttachment).remove(pending);
    }
    return pending.map(({ storageKey }) => storageKey);
  }

  private async findInScope(
    { tenantId, processId, origin }: AttachmentScope,
    attachmentId: string,
  ): Promise<SanctionAttachment> {
    const attachment = await this.dataSource
      .getRepository(SanctionAttachment)
      .findOneBy({
        id: attachmentId,
        tenantId,
        sanctionProcessId: processId,
        origin,
      });
    if (!attachment) throw new NotFoundException('Archivo no encontrado.');
    return attachment;
  }

  private async discard(attachment: SanctionAttachment): Promise<void> {
    await this.dataSource.getRepository(SanctionAttachment).delete({
      id: attachment.id,
      tenantId: attachment.tenantId,
    });
    await this.storage.removeQuietly(
      attachment.tenantId,
      attachment.storageKey,
    );
  }
}

export function assertSanctionFile({
  contentType,
  sizeBytes,
}: DeclaredAttachment) {
  if (!(SANCTION_ATTACHMENT_TYPES as readonly string[]).includes(contentType)) {
    throw new BadRequestException('Solo se admiten archivos PDF, JPG o PNG.');
  }
  if (sizeBytes <= 0 || sizeBytes > SANCTION_ATTACHMENT_LIMITS.maxBytes) {
    throw new BadRequestException('Cada archivo debe pesar como máximo 20 MB.');
  }
}
