import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { FineAssessmentRequest } from '../fine-assessment/assessment/fine-assessor';
import type { FinePrecedent } from '../fine-assessment/rules/fine-calculator';
import { Property } from '../properties/entities/property.entity';
import { SanctionCaseFile } from '../sanction-cases/entities/sanction-case-file.entity';
import { SanctionProcessType } from '../sanction-processes/entities/sanction-process.entity';
import { FIRM_STATUSES } from '../sanction-processes/sanction-process-transitions';
import { ipaFallbackRule } from '../sanction-settings/ipa-fine-setting';
import { IpaFineSettingsService } from '../sanction-settings/ipa-fine-settings.service';

/** Lo que identifica el incumplimiento de una unidad en una asamblea. */
export interface IpaIncident {
  propertyId: string;
  assemblyId: string;
  /** Fecha de la asamblea, `AAAA-MM-DD`. */
  heldOn: string;
  ownerIds: string[];
  /** El propio proceso, que no cuenta como su antecedente. */
  processId?: string;
}

/**
 * Hechos de tasación de un incumplimiento IPA, exista o no el expediente (en
 * el listado se tasa antes de abrirlo). Única fuente de la cuota, los
 * antecedentes en firme y la constante base, para que la vista previa y la
 * tasación fijada al confirmar coincidan.
 */
@Injectable()
export class IpaFineFacts {
  constructor(private readonly settings: IpaFineSettingsService) {}

  async requestFor(
    manager: EntityManager,
    tenantId: string,
    incident: IpaIncident,
  ): Promise<FineAssessmentRequest & { monthlyFee: number | null }> {
    const [property, precedents, setting] = await Promise.all([
      manager
        .getRepository(Property)
        .findOneByOrFail({ id: incident.propertyId, tenantId }),
      this.precedentsOf(manager, tenantId, incident),
      this.settings.valuesOf(tenantId, manager),
    ]);
    return {
      monthlyFee: property.monthlyFee,
      assemblyId: incident.assemblyId,
      fallbackRule: setting ? ipaFallbackRule(setting) : null,
      scheduleId: null,
      facts: {
        processType: SanctionProcessType.AssemblyParticipation,
        conductKey: null,
        occurredOn: incident.heldOn,
        propertyId: incident.propertyId,
        ownerIds: incident.ownerIds,
        respondentIds: incident.ownerIds,
        monthlyFee: property.monthlyFee,
        precedents,
        successiveAmounts: [],
        modifierKeys: [],
      },
    };
  }

  /** Procesos IPA de la misma unidad, en firme y de asambleas anteriores. */
  async precedentsOf(
    manager: EntityManager,
    tenantId: string,
    { propertyId, heldOn, processId }: IpaIncident,
  ): Promise<FinePrecedent[]> {
    const query = manager
      .getRepository(SanctionCaseFile)
      .createQueryBuilder('file')
      .innerJoinAndSelect('file.sanctionProcess', 'process')
      .where('file.tenantId = :tenantId', { tenantId })
      .andWhere('process.type = :type', {
        type: SanctionProcessType.AssemblyParticipation,
      })
      .andWhere('process.propertyId = :propertyId', { propertyId })
      .andWhere('process.status IN (:...firm)', { firm: FIRM_STATUSES })
      .andWhere('file.assemblyDate < :heldOn', { heldOn });
    if (processId) query.andWhere('process.id <> :processId', { processId });
    const files = await query.orderBy('file.assemblyDate', 'ASC').getMany();
    return files.map((file) => {
      const ownerIds = file.owners.map(({ membershipId }) => membershipId);
      return {
        processId: file.sanctionProcessId,
        code: file.sanctionProcess!.code,
        type: SanctionProcessType.AssemblyParticipation,
        conductKey: null,
        occurredOn: file.assemblyDate!,
        propertyId,
        ownerIds,
        // En IPA el proceso se adelanta con los propietarios.
        respondentIds: ownerIds,
      };
    });
  }
}
