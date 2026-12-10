import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type AppEventPayload, OnAppEvent } from '../../shared/events';
import { ClassificationOutcome } from '../fine-assessment/classification/fine-classification-result';
import { PscClassificationService } from './psc-classification.service';
import { findPscIncident, isRegistered } from './psc-incidents';

/** Avisa al Consejo cuando el agente termina la clasificación de un hecho PSC aún en registro. */
@Injectable()
export class PscClassificationListener {
  constructor(
    private readonly dataSource: DataSource,
    private readonly classification: PscClassificationService,
  ) {}

  @OnAppEvent('fine-classification.completed', { channel: 'internal' })
  async onCompleted({
    tenantId,
    processId,
    outcome,
  }: AppEventPayload<'fine-classification.completed'>): Promise<void> {
    const incident = await findPscIncident(
      this.dataSource.manager,
      tenantId,
      processId,
    );
    if (!incident || !isRegistered(incident.sanctionProcess!)) return;
    await this.classification.notifyClassificationReady(
      tenantId,
      processId,
      outcome === (ClassificationOutcome.Classified as string),
    );
  }
}
