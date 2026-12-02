import { Injectable } from '@nestjs/common';
import { type AppEventPayload, OnAppEvent } from '../../shared/events';
import { DefenseAnalysisService } from './defense-analysis.service';

/** Ejecuta el agente fuera de la petición HTTP que lo solicitó. */
@Injectable()
export class DefenseAnalysisListener {
  constructor(private readonly analyses: DefenseAnalysisService) {}

  @OnAppEvent('defense-analysis.requested', { channel: 'internal' })
  run({
    tenantId,
    analysisId,
  }: AppEventPayload<'defense-analysis.requested'>): Promise<void> {
    return this.analyses.run(tenantId, analysisId);
  }
}
