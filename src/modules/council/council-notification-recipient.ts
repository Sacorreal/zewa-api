import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { CouncilSettings } from './entities/council-settings.entity';

/**
 * Destinatario de lo que se comunica al consejo como órgano (p. ej. los
 * flujos sancionatorios): el correo colectivo registrado por el conjunto, no
 * cada miembro por separado. Lo exporta `CouncilModule`.
 */
@Injectable()
export class CouncilNotificationRecipient {
  constructor(
    @InjectRepository(CouncilSettings)
    private readonly settings: Repository<CouncilSettings>,
  ) {}

  /** `null` si el conjunto no ha registrado un correo para el consejo. */
  async emailOf(
    tenantId: string,
    manager?: EntityManager,
  ): Promise<string | null> {
    const repository = manager?.getRepository(CouncilSettings) ?? this.settings;
    const settings = await repository.findOneBy({ tenantId });
    return settings?.notificationEmail ?? null;
  }
}
