import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import type { TenantContext } from '../auth/auth.types';
import { CouncilQueryService } from '../council/council-query.service';
import { MemberSignatures } from '../member-signatures/member-signatures.service';
import { Membership } from '../users/entities/membership.entity';
import type { MemberProfileView } from './member-profile.views';

/**
 * Perfil propio de la persona en el conjunto de la sesión. La membresía sale
 * siempre del contexto validado, nunca del cliente.
 */
@Injectable()
export class MemberProfileService {
  constructor(
    @InjectRepository(Membership)
    private readonly memberships: Repository<Membership>,
    private readonly dataSource: DataSource,
    private readonly council: CouncilQueryService,
    private readonly signatures: MemberSignatures,
    private readonly audit: AuditService,
  ) {}

  async view(context: TenantContext): Promise<MemberProfileView> {
    const { tenantId, membershipId, roles } = context;
    const [membership, seat, hasSignature] = await Promise.all([
      this.memberships.findOneOrFail({
        where: { tenantId, id: membershipId },
        relations: { user: true },
      }),
      this.council.seatOf(tenantId, membershipId),
      this.signatures.exists(context),
    ]);

    return {
      firstName: membership.firstName,
      lastName: membership.lastName,
      documentType: membership.documentType,
      documentNumber: membership.documentNumber,
      email: membership.user!.email,
      phone: membership.phone,
      roles,
      councilSeat: seat
        ? {
            role: seat.role,
            termStartsOn: seat.termStartsOn,
            termEndsOn: seat.termEndsOn,
          }
        : null,
      hasSignature,
    };
  }

  /** Cambia el teléfono; sin `phone` no hay cambio y solo se audita si cambia. */
  async updatePhone(
    context: TenantContext,
    phone: string | null | undefined,
    { actorUserId, meta }: AuditActor,
  ): Promise<MemberProfileView> {
    if (phone !== undefined) {
      const { tenantId, membershipId } = context;
      await this.dataSource.transaction(async (manager) => {
        const repository = manager.getRepository(Membership);
        const membership = await repository.findOneOrFail({
          where: { tenantId, id: membershipId },
          lock: { mode: 'pessimistic_write' },
        });
        if (membership.phone === phone) return;

        await repository.update(membershipId, { phone });
        await this.audit.record(
          {
            actorUserId,
            tenantId,
            action: AuditAction.MemberProfileUpdated,
            entityType: AuditEntityType.Membership,
            entityId: membershipId,
            previousValues: { phone: membership.phone },
            newValues: { phone },
            meta,
          },
          manager,
        );
      });
    }
    return this.view(context);
  }
}
