import { Injectable } from '@nestjs/common';
import { type AppEventPayload, OnAppEvent } from '../../../shared/events';
import { todayInColombia } from '../../../utils/colombia-date';
import { MembershipRoleName } from '../../users/entities/membership-role.entity';
import { PscConciliationService } from './psc-conciliation.service';

/**
 * CA-23: quien recibe el rol del comité de convivencia recibe el aviso de
 * programar las audiencias de los expedientes que siguen en la etapa. Una
 * asignación que empieza en el futuro no genera aviso: aún no puede actuar.
 */
@Injectable()
export class PscCommitteeAppointedListener {
  constructor(private readonly conciliations: PscConciliationService) {}

  @OnAppEvent('role-assignment.granted', { channel: 'internal' })
  async onGranted({
    tenantId,
    membershipId,
    role,
    startsOn,
  }: AppEventPayload<'role-assignment.granted'>): Promise<void> {
    if (
      role !== (MembershipRoleName.ComiteConvivencia as string) ||
      startsOn > todayInColombia()
    ) {
      return;
    }
    await this.conciliations.notifyAppointedMember(tenantId, membershipId);
  }
}
