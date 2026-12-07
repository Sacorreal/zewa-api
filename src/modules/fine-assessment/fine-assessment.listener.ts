import { Injectable } from '@nestjs/common';
import { type AppEventPayload, OnAppEvent } from '../../shared/events';
import { FineClassificationService } from './classification/fine-classification.service';
import { FineScheduleService } from './schedule/fine-schedule.service';

/** Ejecuta el agente tasador fuera de la petición HTTP que lo solicitó. */
@Injectable()
export class FineAssessmentListener {
  constructor(
    private readonly schedules: FineScheduleService,
    private readonly classifications: FineClassificationService,
  ) {}

  @OnAppEvent('fine-schedule-proposal.requested', { channel: 'internal' })
  propose({
    tenantId,
    proposalId,
  }: AppEventPayload<'fine-schedule-proposal.requested'>): Promise<void> {
    return this.schedules.runProposal(tenantId, proposalId);
  }

  @OnAppEvent('fine-classification.requested', { channel: 'internal' })
  classify({
    tenantId,
    classificationId,
  }: AppEventPayload<'fine-classification.requested'>): Promise<void> {
    return this.classifications.run(tenantId, classificationId);
  }
}
