import { ConflictException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { FineScheduleQueryService } from '../fine-assessment/schedule/fine-schedule-query.service';
import type { Property } from '../properties/entities/property.entity';
import { CouncilAuthorityService } from '../sanction-settings/council-authority.service';
import { Tenant } from '../tenants/entities/tenant.entity';

/** Configuración sin la que no se abre un expediente PSC (FLUJO PSC, apartado 3). */
export enum PscRequirement {
  TenantCode = 'TENANT_CODE',
  TenantCity = 'TENANT_CITY',
  FineSchedule = 'FINE_SCHEDULE',
  CouncilAuthority = 'COUNCIL_AUTHORITY',
  MonthlyFee = 'MONTHLY_FEE',
}

export const PSC_REQUIREMENT_MESSAGES: Readonly<
  Record<PscRequirement, string>
> = {
  [PscRequirement.TenantCode]:
    'El conjunto no tiene sigla (NDP): sin ella no se puede numerar el proceso.',
  [PscRequirement.TenantCity]:
    'El conjunto no tiene ciudad registrada en su perfil: las resoluciones la exigen.',
  [PscRequirement.FineSchedule]:
    'La tabla de tasación vigente no tiene conductas de convivencia confirmadas.',
  [PscRequirement.CouncilAuthority]:
    'Falta registrar la facultad sancionatoria del Consejo (documento, artículo y numeral del reglamento).',
  [PscRequirement.MonthlyFee]:
    'La unidad no tiene cuota de expensa común registrada.',
};

export interface PscRequirementsView {
  ready: boolean;
  missing: { requirement: PscRequirement; message: string }[];
}

export const requirementsView = (
  missing: PscRequirement[],
): PscRequirementsView => ({
  ready: missing.length === 0,
  missing: missing.map((requirement) => ({
    requirement,
    message: PSC_REQUIREMENT_MESSAGES[requirement],
  })),
});

/** Verifica la configuración del conjunto y de la unidad antes de abrir un PSC (CA-06). */
@Injectable()
export class PscOpeningRequirements {
  constructor(
    private readonly schedules: FineScheduleQueryService,
    private readonly councilAuthority: CouncilAuthorityService,
  ) {}

  async ofTenant(
    manager: EntityManager,
    tenantId: string,
  ): Promise<PscRequirement[]> {
    // En serie: `manager` puede ser el de una transacción (una sola conexión).
    const tenant = await manager
      .getRepository(Tenant)
      .findOneByOrFail({ id: tenantId });
    const hasConducts = await this.schedules.hasCoexistenceRules(
      tenantId,
      manager,
    );
    const authority = await this.councilAuthority.basisOf(tenantId, manager);
    return [
      ...(tenant.code ? [] : [PscRequirement.TenantCode]),
      ...(tenant.city ? [] : [PscRequirement.TenantCity]),
      ...(hasConducts ? [] : [PscRequirement.FineSchedule]),
      ...(authority ? [] : [PscRequirement.CouncilAuthority]),
    ];
  }

  async view(
    manager: EntityManager,
    tenantId: string,
  ): Promise<PscRequirementsView> {
    return requirementsView(await this.ofTenant(manager, tenantId));
  }

  /** 409 con la lista de lo que falta, para el conjunto y la unidad. */
  async assertReady(
    manager: EntityManager,
    tenantId: string,
    property: Property,
  ): Promise<void> {
    const missing = [
      ...(await this.ofTenant(manager, tenantId)),
      ...unitRequirements(property),
    ];
    if (missing.length) {
      throw new ConflictException({
        message: [
          'No se puede abrir el proceso de convivencia:',
          ...missing.map(
            (requirement) => PSC_REQUIREMENT_MESSAGES[requirement],
          ),
        ],
        missing,
      });
    }
  }
}

/** La cuota es obligatoria aunque la conducta se tase con un valor fijo (tope legal). */
export const unitRequirements = (property: Property): PscRequirement[] =>
  property.monthlyFee ? [] : [PscRequirement.MonthlyFee];
