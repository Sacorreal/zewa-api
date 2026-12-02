import { Inject, Injectable } from '@nestjs/common';
import {
  type AppEventPayload,
  EventBusService,
  OnAppEvent,
} from '../../../events';
import type { EmailTemplateContext } from '../contracts/email-template';
import type { EmailOptions } from '../contracts/email.types';
import { EmailService } from '../email.service';
import { EMAIL_OPTIONS } from '../email.tokens';
import { councilMemberAppointedTemplate } from '../templates/council-member-appointed.template';
import { councilMemberRemovedTemplate } from '../templates/council-member-removed.template';
import { councilNotificationEmailRegisteredTemplate } from '../templates/council-notification-email-registered.template';
import { invitationCreatedTemplate } from '../templates/invitation-created.template';
import { passwordResetRequestedTemplate } from '../templates/password-reset-requested.template';

/** Traduce eventos de dominio en correos. Un método por evento notificable. */
@Injectable()
export class EmailNotificationListener {
  private readonly templateContext: EmailTemplateContext;

  constructor(
    private readonly email: EmailService,
    private readonly eventBus: EventBusService,
    @Inject(EMAIL_OPTIONS) options: EmailOptions,
  ) {
    this.templateContext = { appWebUrl: options.appWebUrl };
  }

  /**
   * Envía la invitación e informa el resultado por el bus para que el dominio
   * lo registre (y permita reenviar si falla). El error se relanza para que
   * quede en el log del consumidor.
   */
  @OnAppEvent('invitation.created', { channel: 'email' })
  async sendInvitation(
    payload: AppEventPayload<'invitation.created'>,
  ): Promise<void> {
    const { invitationId } = payload;
    try {
      const rendered = invitationCreatedTemplate(payload, this.templateContext);
      await this.email.send(payload.email, rendered, {
        idempotencyKey: `invitation-created/${invitationId}`,
      });
    } catch (error) {
      await this.eventBus.emitAndWait('invitation.delivery-failed', {
        invitationId,
        reason: error instanceof Error ? error.message : String(error),
        occurredAt: new Date(),
      });
      throw error;
    }

    await this.eventBus.emitAndWait('invitation.delivery-succeeded', {
      invitationId,
      occurredAt: new Date(),
    });
  }

  /**
   * Envía el enlace de recuperación. No hay estado de entrega que registrar:
   * si falla, el usuario puede pedir otro enlace. El error queda en el log.
   */
  @OnAppEvent('password-reset.requested', { channel: 'email' })
  async sendPasswordReset(
    payload: AppEventPayload<'password-reset.requested'>,
  ): Promise<void> {
    const rendered = passwordResetRequestedTemplate(
      payload,
      this.templateContext,
    );
    await this.email.send(payload.email, rendered, {
      idempotencyKey: `password-reset/${payload.resetId}`,
    });
  }

  /**
   * Enlace para aceptar o rechazar un nombramiento en el consejo. Cada enlace
   * (nombramiento, cambio de rol o reenvío) es un correo distinto. Si falla,
   * el administrador puede reenviarlo; el error queda en el log.
   */
  @OnAppEvent('council-member.appointed', { channel: 'email' })
  async sendCouncilAppointment(
    payload: AppEventPayload<'council-member.appointed'>,
  ): Promise<void> {
    const rendered = councilMemberAppointedTemplate(
      payload,
      this.templateContext,
    );
    await this.email.send(payload.email, rendered, {
      idempotencyKey: `council-member-appointed/${payload.councilMemberId}/${payload.expiresAt.getTime()}`,
    });
  }

  @OnAppEvent('council-member.removed', { channel: 'email' })
  async sendCouncilRemoval(
    payload: AppEventPayload<'council-member.removed'>,
  ): Promise<void> {
    const rendered = councilMemberRemovedTemplate(
      payload,
      this.templateContext,
    );
    await this.email.send(payload.email, rendered, {
      idempotencyKey: `council-member-removed/${payload.councilMemberId}`,
    });
  }

  @OnAppEvent('council.notification-email-registered', { channel: 'email' })
  async sendCouncilNotificationEmailRegistered(
    payload: AppEventPayload<'council.notification-email-registered'>,
  ): Promise<void> {
    const rendered = councilNotificationEmailRegisteredTemplate(
      payload,
      this.templateContext,
    );
    await this.email.send(payload.email, rendered, {
      idempotencyKey: `council-notification-email/${payload.tenantId}/${payload.registeredAt.getTime()}`,
    });
  }
}
