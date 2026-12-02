import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  type AppEventPayload,
  EventBusModule,
  EventBusService,
  EventRegistryService,
} from '../../../events';
import { EmailProvider } from '../contracts/email-provider';
import { EmailNotificationsModule } from '../email-notifications.module';

const flushAsyncHandlers = () =>
  new Promise((resolve) => setImmediate(resolve));

const invitationPayload: AppEventPayload<'invitation.created'> = {
  invitationId: 'inv-1',
  tenantId: 'tenant-1',
  clientName: 'Conjunto Los Pinos',
  email: 'admin@lospinos.co',
  activationToken: 'abc',
  expiresAt: new Date('2026-12-01T15:00:00Z'),
};

describe('EmailNotificationListener', () => {
  let moduleRef: TestingModule;
  let eventBus: EventBusService;
  let send: jest.Mock;
  let logError: jest.SpyInstance;

  beforeEach(async () => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation();
    logError = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    send = jest.fn().mockResolvedValue({ messageId: 'msg-1' });

    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              EMAIL_PROVIDER: 'log',
              EMAIL_FROM: 'ZEWA <no-reply@zewa.co>',
              EMAIL_REPLY_TO: 'soporte@zewa.co',
              ENDPOINT_APP_WEB: 'https://pruebas.zewa.co/',
            }),
          ],
        }),
        EventBusModule,
        EmailNotificationsModule,
      ],
    })
      .overrideProvider(EmailProvider)
      .useValue({ send })
      .compile();
    await moduleRef.init();

    eventBus = moduleRef.get(EventBusService);
  });

  afterEach(async () => {
    await moduleRef.close();
    jest.restoreAllMocks();
  });

  it('se registra como consumidor del canal email', () => {
    expect(moduleRef.get(EventRegistryService).findByChannel('email')).toEqual([
      {
        event: 'invitation.created',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendInvitation',
      },
      {
        event: 'password-reset.requested',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendPasswordReset',
      },
      {
        event: 'council-member.appointed',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilAppointment',
      },
      {
        event: 'council-member.removed',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilRemoval',
      },
      {
        event: 'council.notification-email-registered',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilNotificationEmailRegistered',
      },
    ]);
  });

  it('envía el enlace de recuperación de contraseña', async () => {
    await eventBus.emitAndWait('password-reset.requested', {
      resetId: 'reset-1',
      email: 'residente@lospinos.co',
      resetToken: 'xyz',
      expiresAt: new Date('2026-12-01T15:00:00Z'),
      audience: 'RESIDENT',
      tenantName: null,
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['residente@lospinos.co'],
        idempotencyKey: 'password-reset/reset-1',
        text: expect.stringContaining(
          'https://pruebas.zewa.co/restablecer-contrasena?token=xyz',
        ) as string,
      }),
    );
  });

  it('envía la invitación al administrador del conjunto', async () => {
    eventBus.emit('invitation.created', invitationPayload);
    await flushAsyncHandlers();

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'ZEWA <no-reply@zewa.co>',
        replyTo: 'soporte@zewa.co',
        to: ['admin@lospinos.co'],
        subject: expect.stringContaining('Conjunto Los Pinos') as string,
        idempotencyKey: 'invitation-created/inv-1',
        text: expect.stringContaining(
          'https://pruebas.zewa.co/activar?token=abc',
        ) as string,
      }),
    );
  });

  it('un fallo del proveedor no afecta al emisor', async () => {
    send.mockRejectedValue(new Error('proveedor caído'));

    expect(() =>
      eventBus.emit('invitation.created', invitationPayload),
    ).not.toThrow();
    await flushAsyncHandlers();

    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('EmailNotificationListener.sendInvitation'),
      expect.any(String),
    );
  });

  describe('resultado del envío', () => {
    let succeeded: jest.Mock;
    let failed: jest.Mock;

    beforeEach(() => {
      succeeded = jest.fn();
      failed = jest.fn();
      eventBus.subscribe('invitation.delivery-succeeded', succeeded);
      eventBus.subscribe('invitation.delivery-failed', failed);
    });

    it('informa el envío exitoso antes de que termine emitAndWait', async () => {
      await eventBus.emitAndWait('invitation.created', invitationPayload);

      expect(succeeded).toHaveBeenCalledWith(
        expect.objectContaining({ invitationId: 'inv-1' }),
      );
      expect(failed).not.toHaveBeenCalled();
    });

    it('informa el fallo sin incluir el token de activación', async () => {
      send.mockRejectedValue(new Error('proveedor caído'));

      await eventBus.emitAndWait('invitation.created', invitationPayload);

      expect(failed).toHaveBeenCalledWith({
        invitationId: 'inv-1',
        reason: 'proveedor caído',
        occurredAt: expect.any(Date) as Date,
      });
      expect(succeeded).not.toHaveBeenCalled();
    });
  });
});
