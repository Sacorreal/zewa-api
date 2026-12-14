import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { StorageService } from '../../../shared/storage';
import { businessDaysUntil } from '../../../utils/business-days';
import { todayInColombia } from '../../../utils/colombia-date';
import { UnitLocationSchemes } from '../../properties/unit-location/unit-location-schemes';
import { CaseRecipients } from '../../sanction-cases/case-recipients';
import type { CaseRespondentSet } from '../../sanction-cases/case-respondents';
import { describeRespondentCapacity } from '../../sanction-cases/respondent-capacity';
import { SanctionProcessStatus } from '../../sanction-processes/entities/sanction-process.entity';
import {
  formatCitations,
  joinNames,
} from '../../sanction-documents/template-formatters';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { TenantLogoStorage } from '../../tenants/tenant-logo';
import { formatUnitLocation } from '../../tenants/unit-location-scheme';
import { MembershipsService } from '../../users/memberships.service';
import type { PscIncident } from '../entities/psc-incident.entity';
import { findPscIncidentOrFail } from '../psc-incidents';
import {
  CONCILIATION_OUTCOME_LABELS,
  conciliationPartiesOf,
} from './conciliation-rules';
import { PscConciliation } from './entities/psc-conciliation.entity';
import { PscConciliationService } from './psc-conciliation.service';
import type {
  ConciliationWaiverView,
  PscConciliationSummaryView,
  PscConciliationView,
} from './psc-conciliation.views';

const hearingOf = ({
  hearingDate,
  hearingTime,
  hearingPlace,
}: PscConciliation) =>
  hearingDate && hearingTime && hearingPlace
    ? { date: hearingDate, time: hearingTime, place: hearingPlace }
    : null;

/** Consultas de la conciliación previa: ficha, bandeja del comité y página de renuncia. */
@Injectable()
export class PscConciliationQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly recipients: CaseRecipients,
    private readonly schemes: UnitLocationSchemes,
    private readonly storage: StorageService,
    private readonly memberships: MembershipsService,
    private readonly logos: TenantLogoStorage,
    private readonly conciliations: PscConciliationService,
  ) {}

  /** Etapa del expediente para su ficha; `null` si nunca entró en conciliación. */
  async viewOf(
    incident: PscIncident,
    respondents: CaseRespondentSet,
    unitLocation: string,
  ): Promise<PscConciliationView | null> {
    const { manager } = this.dataSource;
    const { tenantId, sanctionProcessId } = incident;
    const conciliation = await manager.getRepository(PscConciliation).findOne({
      where: { tenantId, sanctionProcessId },
      relations: { recordAttachment: true },
    });
    if (!conciliation) return null;
    const [tenant, committee, recorders] = await Promise.all([
      manager.getRepository(Tenant).findOneByOrFail({ id: tenantId }),
      this.recipients.committeeOf(manager, tenantId),
      this.memberships.displayNamesOf(
        tenantId,
        conciliation.recordedById ? [conciliation.recordedById] : [],
      ),
    ]);
    const names = respondents.people.map(({ name }) => name);
    const { recordAttachment: record } = conciliation;
    return {
      enteredOn: conciliation.enteredOn,
      termDays: conciliation.termDays,
      deadline: conciliation.deadline,
      businessDaysLeft: businessDaysUntil(
        todayInColombia(),
        conciliation.deadline,
      ),
      basis: formatCitations(conciliation.basis),
      parties: conciliationPartiesOf({
        respondents: joinNames(names),
        respondentCapacity: describeRespondentCapacity({
          capacity: respondents.capacity,
          names,
        }),
        unitLocation,
        tenantName: tenant.name,
        affectedPartyName: incident.affectedPartyName,
      }),
      hearing: hearingOf(conciliation),
      scheduleCount: conciliation.scheduleCount,
      canSchedule: !conciliation.outcome && conciliation.scheduleCount < 2,
      outcome: conciliation.outcome,
      outcomeLabel:
        conciliation.outcome &&
        CONCILIATION_OUTCOME_LABELS[conciliation.outcome],
      outcomeOn: conciliation.outcomeOn,
      waiver: conciliation.waiverChannel && {
        channel: conciliation.waiverChannel,
        byName: conciliation.waivedByName,
        reason: conciliation.waiverReason,
      },
      commitments: conciliation.commitments,
      record: record
        ? {
            id: record.id,
            fileName: record.fileName,
            url: await this.storage.getAccessUrl(
              tenantId,
              record.storageKey,
              'private',
            ),
          }
        : null,
      recordedByName: conciliation.recordedById
        ? (recorders.get(conciliation.recordedById) ?? null)
        : null,
      committee: committee.map(({ name }) => ({ name })),
    };
  }

  /** Bandeja del comité: las conciliaciones del conjunto, las más recientes primero. */
  async list(tenantId: string): Promise<PscConciliationSummaryView[]> {
    const [scheme, conciliations] = await Promise.all([
      this.schemes.of(tenantId),
      this.dataSource.getRepository(PscConciliation).find({
        where: { tenantId },
        relations: { sanctionProcess: { property: true } },
        order: { enteredOn: 'DESC', createdAt: 'DESC' },
      }),
    ]);
    return conciliations.map((conciliation) => {
      const process = conciliation.sanctionProcess!;
      return {
        processId: process.id,
        code: process.code,
        status: process.status,
        unitLocation: formatUnitLocation(scheme, process.property!),
        enteredOn: conciliation.enteredOn,
        deadline: conciliation.deadline,
        hearing: hearingOf(conciliation),
        outcome: conciliation.outcome,
      };
    });
  }

  /** Página pública de renuncia; 400 si el enlace no es válido o ya se usó. */
  async waiverView(token: string): Promise<ConciliationWaiverView> {
    const link = await this.conciliations.findWaiverLink(token);
    const { manager } = this.dataSource;
    const [incident, conciliation, scheme] = await Promise.all([
      findPscIncidentOrFail(manager, link.tenantId, link.sanctionProcessId),
      manager.getRepository(PscConciliation).findOneByOrFail({
        tenantId: link.tenantId,
        sanctionProcessId: link.sanctionProcessId,
      }),
      this.schemes.of(link.tenantId),
    ]);
    const tenant = await manager
      .getRepository(Tenant)
      .findOneByOrFail({ id: link.tenantId });
    const process = incident.sanctionProcess!;
    return {
      tenantName: tenant.name,
      tenantLogoUrl: await this.logos.urlFor(tenant.id, tenant.logoKey),
      processCode: process.code,
      unitLocation: formatUnitLocation(scheme, process.property!),
      recipientName: link.recipientName,
      hearing: hearingOf(conciliation),
      deadline: conciliation.deadline,
      open:
        process.status === SanctionProcessStatus.InConciliation &&
        !conciliation.outcome,
    };
  }
}
