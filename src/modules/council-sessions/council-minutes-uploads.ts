import { createHash } from 'node:crypto';
import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  arrivedUploadSize,
  assertDeclaredSize,
  StorageService,
} from '../../shared/storage';
import { colombiaYearOf } from '../../utils/colombia-date';
import { assertFileAllowed } from '../../utils/files/file-rules';
import { translateInvalidPdf } from '../../utils/files/readable-pdf';
import { countPdfPages } from '../../utils/pdf';
import { AuditAction } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { formatCouncilMinutesCode } from './council-minutes-code';
import { CouncilMinutesNumbering } from './council-minutes-numbering';
import { CouncilSessionAudit } from './council-session-audit';
import { MINUTES_FILE_RULE, minutesUploadError } from './council-session-rules';
import type {
  MinutesUploadResult,
  MinutesUploadTarget,
} from './council-sessions.views';
import type { RequestMinutesUploadDto } from './dto/council-session.dto';
import { CouncilMinutesUpload } from './entities/council-minutes-upload.entity';
import { CouncilSessionInvitee } from './entities/council-session-invitee.entity';
import {
  type CouncilSession,
  CouncilSessionStatus,
} from './entities/council-session.entity';
import { findCouncilSession } from './find-council-session';

const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

export const MINUTES_UPLOAD_MESSAGES = {
  noReservation:
    'No hay una carga del acta en curso. Vuelve a elegir el archivo.',
} as const;

/** Archivo del acta ya verificado en el storage. */
interface VerifiedMinutes {
  upload: CouncilMinutesUpload;
  sha256: string;
}

/**
 * Carga del acta de una sesión del Consejo (subida directa: reservar → `PUT`
 * → confirmar). La primera confirmación asigna el consecutivo del año de la
 * sesión; las siguientes reemplazan el archivo y conservan el número, hasta
 * que el acta se envía a firma.
 */
@Injectable()
export class CouncilMinutesUploads {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly numbering: CouncilMinutesNumbering,
    private readonly audit: CouncilSessionAudit,
  ) {}

  async reserve(
    tenantId: string,
    sessionId: string,
    file: RequestMinutesUploadDto,
    actor: AuditActor,
  ): Promise<MinutesUploadTarget> {
    const contentType = file.contentType?.trim() || DEFAULT_CONTENT_TYPE;
    assertFileAllowed(MINUTES_FILE_RULE, { ...file, contentType });

    const { target, replacedKey } = await this.dataSource.transaction(
      async (manager) => {
        const session = await this.lockOpen(manager, tenantId, sessionId);
        const uploads = manager.getRepository(CouncilMinutesUpload);
        const previous = await uploads.findOneBy({ sessionId: session.id });
        const target = await this.storage.createUploadTarget({
          tenantId,
          category: 'council-sessions',
          fileName: file.fileName,
          contentType,
        });
        await uploads.save(
          uploads.create({
            tenantId,
            sessionId: session.id,
            storageKey: target.key,
            fileName: file.fileName,
            sizeBytes: file.sizeBytes,
            reservedById: actor.actorUserId,
          }),
        );
        return { target, replacedKey: previous?.storageKey ?? null };
      },
    );
    await this.storage.removeQuietly(tenantId, replacedKey);
    return { uploadUrl: target.uploadUrl, contentType };
  }

  /**
   * Verifica el archivo fuera de la transacción (un PDF inválido no consume
   * número) y lo incorpora a la sesión con su fila bloqueada.
   */
  async confirm(
    tenantId: string,
    sessionId: string,
    actor: AuditActor,
  ): Promise<MinutesUploadResult> {
    const verified = await this.verify(tenantId, sessionId);

    const { code, replacedKey } = await this.dataSource.transaction(
      async (manager) => {
        const session = await this.lockOpen(manager, tenantId, sessionId);
        const current = await manager
          .getRepository(CouncilMinutesUpload)
          .findOneBy({ sessionId: session.id });
        if (current?.storageKey !== verified.upload.storageKey) {
          throw new ConflictException(MINUTES_UPLOAD_MESSAGES.noReservation);
        }
        const replacedKey = session.minutesKey;
        const code = session.minutesCode
          ? await this.replace(manager, session, verified, actor)
          : await this.load(manager, session, verified, actor);
        await manager
          .getRepository(CouncilMinutesUpload)
          .delete({ sessionId: session.id });
        return { code, replacedKey };
      },
    );
    await this.storage.removeQuietly(tenantId, replacedKey);
    return { minutesCode: code };
  }

  /** Libera la reserva si el `PUT` del navegador falló. */
  async cancel(tenantId: string, sessionId: string): Promise<void> {
    const upload = await this.dataSource
      .getRepository(CouncilMinutesUpload)
      .findOneBy({ tenantId, sessionId });
    if (upload) await this.discard(upload);
  }

  /** Primera carga: asigna el consecutivo del año de la sesión y cierra la asistencia. */
  private async load(
    manager: EntityManager,
    session: CouncilSession,
    verified: VerifiedMinutes,
    actor: AuditActor,
  ): Promise<string> {
    const year = colombiaYearOf(session.heldAt);
    const number = await this.numbering.next(manager, session.tenantId, year);
    const code = formatCouncilMinutesCode({ year, number });
    const previousStatus = session.status;
    Object.assign(session, this.fileColumns(verified, actor), {
      minutesYear: year,
      minutesNumber: number,
      minutesCode: code,
      status: CouncilSessionStatus.MinutesLoaded,
    });
    await manager.save(session);
    if (previousStatus === CouncilSessionStatus.Convened) {
      await manager
        .getRepository(CouncilSessionInvitee)
        .update(
          { tenantId: session.tenantId, sessionId: session.id },
          { tokenHash: null, tokenExpiresAt: null },
        );
    }
    await this.audit.record(manager, actor, session, {
      action: AuditAction.CouncilMinutesUploaded,
      previousValues: { status: previousStatus },
      newValues: { ...this.auditValuesOf(session), status: session.status },
    });
    return code;
  }

  /** Reemplazo antes de enviar a firma: conserva el número. */
  private async replace(
    manager: EntityManager,
    session: CouncilSession,
    verified: VerifiedMinutes,
    actor: AuditActor,
  ): Promise<string> {
    const previous = this.auditValuesOf(session);
    Object.assign(session, this.fileColumns(verified, actor));
    await manager.save(session);
    await this.audit.record(manager, actor, session, {
      action: AuditAction.CouncilMinutesReplaced,
      previousValues: previous,
      newValues: this.auditValuesOf(session),
    });
    return session.minutesCode as string;
  }

  private fileColumns(
    { upload, sha256 }: VerifiedMinutes,
    actor: AuditActor,
  ): Partial<CouncilSession> {
    return {
      minutesKey: upload.storageKey,
      minutesFileName: upload.fileName,
      minutesSizeBytes: upload.sizeBytes,
      minutesSha256: sha256,
      minutesUploadedAt: new Date(),
      minutesUploadedById: actor.actorUserId,
    };
  }

  /** Lo que se audita del acta: nunca la key del storage. */
  private auditValuesOf(session: CouncilSession) {
    return {
      minutesCode: session.minutesCode,
      fileName: session.minutesFileName,
      sizeBytes: session.minutesSizeBytes,
      sha256: session.minutesSha256,
    };
  }

  /** Tamaño declarado, PDF legible y huella; si algo falla, descarta la reserva. */
  private async verify(
    tenantId: string,
    sessionId: string,
  ): Promise<VerifiedMinutes> {
    const upload = await this.dataSource
      .getRepository(CouncilMinutesUpload)
      .findOneBy({ tenantId, sessionId });
    if (!upload) {
      throw new ConflictException(MINUTES_UPLOAD_MESSAGES.noReservation);
    }
    const storedSize = await arrivedUploadSize(this.storage, upload);
    try {
      assertDeclaredSize(upload, storedSize);
      const content = await this.storage.read(tenantId, upload.storageKey);
      await translateInvalidPdf(() =>
        countPdfPages({ fileName: upload.fileName, content }),
      );
      return {
        upload,
        sha256: createHash('sha256').update(content).digest('hex'),
      };
    } catch (error) {
      await this.discard(upload);
      throw error;
    }
  }

  private async discard(upload: CouncilMinutesUpload): Promise<void> {
    await this.dataSource.getRepository(CouncilMinutesUpload).delete({
      sessionId: upload.sessionId,
      storageKey: upload.storageKey,
    });
    await this.storage.removeQuietly(upload.tenantId, upload.storageKey);
  }

  private async lockOpen(
    manager: EntityManager,
    tenantId: string,
    sessionId: string,
  ): Promise<CouncilSession> {
    const session = await findCouncilSession(
      manager,
      tenantId,
      sessionId,
      true,
    );
    const error = minutesUploadError(session);
    if (error) throw new ConflictException(error);
    return session;
  }
}
