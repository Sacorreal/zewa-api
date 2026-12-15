import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, In, Repository } from 'typeorm';
import { StorageService } from '../../shared/storage';
import type { ValidatedPng } from '../../utils/image/png-upload';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { TenantContext } from '../auth/auth.types';
import { MemberSignature } from './entities/member-signature.entity';

export interface MemberSignatureView {
  /** URL prefirmada de la imagen, o `null` si la persona no registró firma. */
  url: string | null;
  updatedAt: Date | null;
}

/** Imagen guardada de la firma (la key es privada: solo la usan otros módulos). */
export interface MemberSignatureImage {
  tenantId: string;
  key: string;
}

const NO_SIGNATURE: MemberSignatureView = { url: null, updatedAt: null };

/**
 * Firma PNG opcional de cada persona del conjunto. Solo la gestiona su dueño
 * (la membresía sale de la sesión); los flujos que firman documentos la leen
 * con `imageOf` y la copian para que un cambio posterior no los altere.
 */
@Injectable()
export class MemberSignatures {
  constructor(
    @InjectRepository(MemberSignature)
    private readonly signatures: Repository<MemberSignature>,
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  async view({
    tenantId,
    membershipId,
  }: TenantContext): Promise<MemberSignatureView> {
    const signature = await this.signatures.findOneBy({
      tenantId,
      membershipId,
    });
    return signature ? this.toView(signature) : NO_SIGNATURE;
  }

  exists({ tenantId, membershipId }: TenantContext): Promise<boolean> {
    return this.signatures.existsBy({ tenantId, membershipId });
  }

  async imageOf(
    membershipId: string,
    manager?: EntityManager,
  ): Promise<MemberSignatureImage | null> {
    const repository = manager
      ? manager.getRepository(MemberSignature)
      : this.signatures;
    const signature = await repository.findOneBy({ membershipId });
    return signature
      ? { tenantId: signature.tenantId, key: signature.imageKey }
      : null;
  }

  /** Membresías (de las indicadas) que tienen una firma registrada. */
  async registeredAmong(
    membershipIds: readonly string[],
  ): Promise<Set<string>> {
    if (!membershipIds.length) return new Set();
    const signatures = await this.signatures.find({
      select: { membershipId: true },
      where: { membershipId: In([...membershipIds]) },
    });
    return new Set(signatures.map(({ membershipId }) => membershipId));
  }

  /** URL prefirmada de la firma de una persona, o `null` si no la registró. */
  async previewUrlOf(membershipId: string): Promise<string | null> {
    const signature = await this.signatures.findOneBy({ membershipId });
    return signature ? (await this.toView(signature)).url : null;
  }

  /** Carga o reemplaza la firma; la imagen anterior se borra tras el commit. */
  async replace(
    { tenantId, membershipId }: TenantContext,
    image: ValidatedPng,
    { actorUserId, meta }: AuditActor,
  ): Promise<MemberSignatureView> {
    const { key } = await this.storage.upload({
      tenantId,
      category: 'signatures',
      visibility: 'private',
      ...image,
    });

    const { saved, previousKey } = await this.storage.withUploadRollback(
      tenantId,
      [key],
      () =>
        this.dataSource.transaction(async (manager) => {
          const repository = manager.getRepository(MemberSignature);
          const previous = await repository.findOne({
            where: { tenantId, membershipId },
            lock: { mode: 'pessimistic_write' },
          });
          const saved = await repository.save(
            repository.create({ membershipId, tenantId, imageKey: key }),
          );
          await this.audit.record(
            {
              actorUserId,
              tenantId,
              action: AuditAction.MemberSignatureUpdated,
              entityType: AuditEntityType.MemberSignature,
              entityId: membershipId,
              newValues: { replaced: previous !== null },
              meta,
            },
            manager,
          );
          return { saved, previousKey: previous?.imageKey ?? null };
        }),
    );

    await this.storage.removeQuietly(tenantId, previousKey);
    return this.toView(saved);
  }

  async remove(
    { tenantId, membershipId }: TenantContext,
    { actorUserId, meta }: AuditActor,
  ): Promise<void> {
    const removedKey = await this.dataSource.transaction(async (manager) => {
      const repository = manager.getRepository(MemberSignature);
      const signature = await repository.findOne({
        where: { tenantId, membershipId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!signature) {
        throw new NotFoundException('No tienes una firma registrada.');
      }
      await repository.delete({ membershipId });
      await this.audit.record(
        {
          actorUserId,
          tenantId,
          action: AuditAction.MemberSignatureRemoved,
          entityType: AuditEntityType.MemberSignature,
          entityId: membershipId,
          meta,
        },
        manager,
      );
      return signature.imageKey;
    });

    await this.storage.removeQuietly(tenantId, removedKey);
  }

  private async toView(
    signature: MemberSignature,
  ): Promise<MemberSignatureView> {
    return {
      url: await this.storage.getAccessUrl(
        signature.tenantId,
        signature.imageKey,
        'private',
      ),
      updatedAt: signature.updatedAt,
    };
  }
}
