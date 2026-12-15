import { Inject, Injectable } from '@nestjs/common';
import {
  type AppEventName,
  type AppEventPayload,
  EventBusService,
  OnAppEvent,
} from '../../../events';
import {
  type TenantEmailBrand,
  TenantEmailBrandSource,
} from '../contracts/email-branding';
import type {
  EmailTemplateContext,
  RenderedEmail,
  TenantEmailTemplate,
} from '../contracts/email-template';
import type { EmailAttachment, EmailOptions } from '../contracts/email.types';
import { emailAddressOf } from '../email-address';
import { hashToken } from '../../../../utils/crypto/secure-token';
import { EmailService } from '../email.service';
import { StorageService } from '../../../storage';
import { EMAIL_OPTIONS } from '../email.tokens';
import { councilMemberAppointedTemplate } from '../templates/council-member-appointed.template';
import { councilMemberRemovedTemplate } from '../templates/council-member-removed.template';
import {
  councilMinutesSignatureAnsweredTemplate,
  councilMinutesSignatureDeclinedTemplate,
  councilMinutesSignatureRequestedTemplate,
  councilSessionClosedTemplate,
} from '../templates/council-minutes-signature.templates';
import {
  type CalendarOrganizer,
  councilSessionCalendarAttachment,
} from '../templates/council-session-calendar';
import {
  councilSessionCancelledTemplate,
  councilSessionConvenedTemplate,
} from '../templates/council-session.templates';
import { councilNotificationEmailRegisteredTemplate } from '../templates/council-notification-email-registered.template';
import { invitationCreatedTemplate } from '../templates/invitation-created.template';
import { memberActivationTemplate } from '../templates/member-activation.template';
import { passwordResetRequestedTemplate } from '../templates/password-reset-requested.template';
import { sanctionNoticeTemplate } from '../templates/sanction-notice.template';

interface TenantEmail<E extends AppEventName> {
  tenantId: string;
  to: string;
  template: TenantEmailTemplate<E>;
  payload: AppEventPayload<E>;
  idempotencyKey: string;
  /** Adjuntos que dependen de la identidad del conjunto (p. ej. el `.ics`). */
  attachmentsFor?: (tenant: TenantEmailBrand) => EmailAttachment[];
}

/**
 * Traduce eventos de dominio en correos. Un método por evento notificable.
 * Los correos a miembros de un conjunto salen a su nombre (`sendForTenant`).
 */
@Injectable()
export class EmailNotificationListener {
  private readonly templateContext: EmailTemplateContext;
  private readonly fromAddress: string;

  constructor(
    private readonly email: EmailService,
    private readonly eventBus: EventBusService,
    private readonly tenantBrands: TenantEmailBrandSource,
    private readonly storage: StorageService,
    @Inject(EMAIL_OPTIONS) options: EmailOptions,
  ) {
    this.templateContext = { appWebUrl: options.appWebUrl };
    this.fromAddress = emailAddressOf(options.from);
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
      const rendered = await this.renderInvitation(payload);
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
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilMemberAppointedTemplate,
      payload,
      idempotencyKey: `council-member-appointed/${payload.councilMemberId}/${payload.expiresAt.getTime()}`,
    });
  }

  @OnAppEvent('council-member.removed', { channel: 'email' })
  async sendCouncilRemoval(
    payload: AppEventPayload<'council-member.removed'>,
  ): Promise<void> {
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilMemberRemovedTemplate,
      payload,
      idempotencyKey: `council-member-removed/${payload.councilMemberId}`,
    });
  }

  @OnAppEvent('council.notification-email-registered', { channel: 'email' })
  async sendCouncilNotificationEmailRegistered(
    payload: AppEventPayload<'council.notification-email-registered'>,
  ): Promise<void> {
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilNotificationEmailRegisteredTemplate,
      payload,
      idempotencyKey: `council-notification-email/${payload.tenantId}/${payload.registeredAt.getTime()}`,
    });
  }

  /** Convocatoria a una sesión del Consejo, con la invitación de calendario. */
  @OnAppEvent('council-session.convened', { channel: 'email' })
  async sendCouncilSessionConvocation(
    payload: AppEventPayload<'council-session.convened'>,
  ): Promise<void> {
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilSessionConvenedTemplate,
      payload,
      // Cada enlace (convocatoria o reenvío) es un correo distinto; el token no viaja al proveedor.
      idempotencyKey: `council-session-convened/${payload.inviteeId}/${hashToken(payload.responseToken).slice(0, 16)}`,
      attachmentsFor: (tenant) => [
        councilSessionCalendarAttachment(
          payload,
          'REQUEST',
          this.organizerOf(tenant),
        ),
      ],
    });
  }

  /** Cancelación de una sesión convocada: retira el evento del calendario. */
  @OnAppEvent('council-session.cancelled', { channel: 'email' })
  async sendCouncilSessionCancellation(
    payload: AppEventPayload<'council-session.cancelled'>,
  ): Promise<void> {
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilSessionCancelledTemplate,
      payload,
      idempotencyKey: `council-session-cancelled/${payload.inviteeId}`,
      attachmentsFor: (tenant) => [
        councilSessionCalendarAttachment(
          payload,
          'CANCEL',
          this.organizerOf(tenant),
        ),
      ],
    });
  }

  /** Solicitud de firma del acta (o su reenvío), con el acta en PDF adjunta. */
  @OnAppEvent('council-session.signature-requested', { channel: 'email' })
  async sendCouncilMinutesSignatureRequest(
    payload: AppEventPayload<'council-session.signature-requested'>,
  ): Promise<void> {
    const minutes = await this.storage.read(
      payload.tenantId,
      payload.minutesKey,
    );
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilMinutesSignatureRequestedTemplate,
      payload,
      // Cada enlace (solicitud o reenvío) es un correo distinto; el token no viaja al proveedor.
      idempotencyKey: `council-minutes-signature/${payload.signerId}/${hashToken(payload.signatureToken).slice(0, 16)}`,
      attachmentsFor: () => [
        {
          filename: payload.minutesFileName,
          content: minutes,
          contentType: 'application/pdf',
        },
      ],
    });
  }

  /** Constancia al firmante de su respuesta al acta. */
  @OnAppEvent('council-session.signature-answered', { channel: 'email' })
  async sendCouncilMinutesSignatureReceipt(
    payload: AppEventPayload<'council-session.signature-answered'>,
  ): Promise<void> {
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilMinutesSignatureAnsweredTemplate,
      payload,
      idempotencyKey: `council-minutes-signature-answered/${payload.signerId}`,
    });
  }

  /** Sesión cerrada: el acta firmada (acta + hoja de firmas) adjunta. */
  @OnAppEvent('council-session.closed', { channel: 'email' })
  async sendCouncilSessionClosed(
    payload: AppEventPayload<'council-session.closed'>,
  ): Promise<void> {
    const signedMinutes = await this.storage.read(
      payload.tenantId,
      payload.signedMinutesKey,
    );
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilSessionClosedTemplate,
      payload,
      idempotencyKey: `council-session-closed/${payload.sessionId}/${payload.email.toLowerCase()}`,
      attachmentsFor: () => [
        {
          filename: payload.signedMinutesFileName,
          content: signedMinutes,
          contentType: 'application/pdf',
        },
      ],
    });
  }

  /** Aviso a quien creó la sesión: un firmante no firmó el acta. */
  @OnAppEvent('council-session.signature-declined', { channel: 'email' })
  async sendCouncilMinutesSignatureDeclined(
    payload: AppEventPayload<'council-session.signature-declined'>,
  ): Promise<void> {
    await this.sendForTenant({
      tenantId: payload.tenantId,
      to: payload.email,
      template: councilMinutesSignatureDeclinedTemplate,
      payload,
      idempotencyKey: `council-minutes-signature-declined/${payload.signerId}`,
    });
  }

  /**
   * Correo de un expediente sancionatorio, con sus PDF adjuntos. Si se
   * rastrea su entrega, informa el resultado por el bus: la primera entrega
   * a un destinatario principal es la fecha de notificación del acto.
   */
  @OnAppEvent('sanction-notice.requested', { channel: 'email' })
  async sendSanctionNotice(
    payload: AppEventPayload<'sanction-notice.requested'>,
  ): Promise<void> {
    const { notificationId, tenantId } = payload;
    try {
      const attachments = await Promise.all(
        payload.attachments.map(async ({ storageKey, fileName }) => ({
          filename: fileName,
          content: await this.storage.read(tenantId, storageKey),
        })),
      );
      const rendered = await this.renderForTenant(
        tenantId,
        sanctionNoticeTemplate,
        payload,
      );
      await this.email.send(payload.to.email, rendered, {
        idempotencyKey: payload.idempotencyKey,
        attachments,
      });
    } catch (error) {
      if (notificationId) {
        await this.eventBus.emitAndWait('sanction-notice.delivery-failed', {
          notificationId,
          reason: error instanceof Error ? error.message : String(error),
          occurredAt: new Date(),
        });
      }
      throw error;
    }
    if (notificationId) {
      await this.eventBus.emitAndWait('sanction-notice.delivery-succeeded', {
        notificationId,
        occurredAt: new Date(),
      });
    }
  }

  /**
   * La activación del administrador es de la plataforma (marca ZEWA); la de
   * una persona del conjunto sale a nombre del conjunto.
   */
  private renderInvitation(
    payload: AppEventPayload<'invitation.created'>,
  ): Promise<RenderedEmail> {
    return payload.audience === 'MEMBER'
      ? this.renderForTenant(
          payload.tenantId,
          memberActivationTemplate,
          payload,
        )
      : Promise.resolve(
          invitationCreatedTemplate(payload, this.templateContext),
        );
  }

  /** Arma el correo con el nombre y el logo del conjunto. */
  private async renderForTenant<E extends AppEventName>(
    tenantId: string,
    template: TenantEmailTemplate<E>,
    payload: AppEventPayload<E>,
  ): Promise<RenderedEmail> {
    const tenant = await this.tenantBrands.brandOf(tenantId);
    return template(payload, { ...this.templateContext, tenant });
  }

  /** Envía a nombre del conjunto un correo armado con su nombre y logo. */
  private async sendForTenant<E extends AppEventName>({
    tenantId,
    to,
    template,
    payload,
    idempotencyKey,
    attachmentsFor,
  }: TenantEmail<E>): Promise<void> {
    const tenant = await this.tenantBrands.brandOf(tenantId);
    const rendered = template(payload, { ...this.templateContext, tenant });
    await this.email.send(to, rendered, {
      idempotencyKey,
      attachments: attachmentsFor?.(tenant),
    });
  }

  /** El conjunto organiza el evento, con su correo de contacto o el de envío. */
  private organizerOf(tenant: TenantEmailBrand): CalendarOrganizer {
    return {
      tenantName: tenant.name,
      email: tenant.replyTo ?? this.fromAddress,
    };
  }
}
