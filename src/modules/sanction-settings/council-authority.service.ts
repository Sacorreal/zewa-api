import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import {
  type CouncilAuthorityBasis,
  councilAuthorityError,
  formatCouncilAuthority,
  normalizeCouncilAuthority,
  sameCouncilAuthority,
} from './council-authority';
import { CouncilAuthoritySetting } from './entities/council-authority-setting.entity';
import type { CouncilAuthorityView } from './sanction-settings.views';

const basisOf = ({
  document,
  article,
  numeral,
}: CouncilAuthorityBasis): CouncilAuthorityBasis => ({
  document,
  article,
  numeral,
});

/** Facultad sancionatoria del Consejo que registra el administrador. */
@Injectable()
export class CouncilAuthorityService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** `null` si el conjunto aún no la registra. */
  async basisOf(
    tenantId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<CouncilAuthorityBasis | null> {
    const saved = await manager
      .getRepository(CouncilAuthoritySetting)
      .findOneBy({ tenantId });
    return saved && basisOf(saved);
  }

  async view(tenantId: string): Promise<CouncilAuthorityView> {
    const saved = await this.dataSource
      .getRepository(CouncilAuthoritySetting)
      .findOneBy({ tenantId });
    return toView(saved);
  }

  async update(
    tenantId: string,
    input: CouncilAuthorityBasis,
    { actorUserId, meta }: AuditActor,
  ): Promise<CouncilAuthorityView> {
    const basis = normalizeCouncilAuthority(input);
    const error = councilAuthorityError(basis);
    if (error) throw new BadRequestException(error);

    const saved = await this.dataSource.transaction(async (manager) => {
      const previous = await this.basisOf(tenantId, manager);
      const repository = manager.getRepository(CouncilAuthoritySetting);
      const saved = await repository.save(
        repository.create({ tenantId, ...basis, updatedById: actorUserId }),
      );
      if (!previous || !sameCouncilAuthority(previous, basis)) {
        await this.audit.record(
          {
            actorUserId,
            tenantId,
            action: AuditAction.CouncilAuthorityUpdated,
            entityType: AuditEntityType.CouncilAuthority,
            entityId: tenantId,
            previousValues: previous && { ...previous },
            newValues: { ...basis },
            meta,
          },
          manager,
        );
      }
      return saved;
    });
    return toView(saved);
  }
}

function toView(saved: CouncilAuthoritySetting | null): CouncilAuthorityView {
  const basis = saved && basisOf(saved);
  return {
    basis,
    text: basis && formatCouncilAuthority(basis),
    updatedAt: saved?.updatedAt ?? null,
  };
}
