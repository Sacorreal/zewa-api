import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  type AppEventPayload,
  EventBusModule,
  EventBusService,
  EventRegistryService,
} from '../../../events';
import { Global, Injectable, Module } from '@nestjs/common';
import { StorageService } from '../../../storage';
import {
  type TenantEmailBrand,
  TenantEmailBrandSource,
} from '../contracts/email-branding';
import { EmailProvider } from '../contracts/email-provider';
import { EmailNotificationsModule } from '../email-notifications.module';

const flushAsyncHandlers = () =>
  new Promise((resolve) => setImmediate(resolve));

const invitationPayload: AppEventPayload<'invitation.created'> = {
  invitationId: 'inv-1',
  tenantId: 'tenant-1',
  clientName: 'Conjunto Los Pinos',
  email: 'admin@lospinos.co',
  recipientName: null,
  audience: 'ADMINISTRATOR',
  activationToken: 'abc',
  expiresAt: new Date('2026-12-01T15:00:00Z'),
};

const PINOS_BRAND: TenantEmailBrand = {
  name: 'Conjunto Los Pinos',
  logoUrl: 'https://cdn.zewa.co/tenants/tenant-1/branding/logo.png',
  replyTo: 'administracion@lospinos.co',
};

@Injectable()
class StubTenantBrands extends TenantEmailBrandSource {
  brandOf = jest.fn((tenantId: string) =>
    Promise.resolve({
      ...PINOS_BRAND,
      name: `${PINOS_BRAND.name} (${tenantId})`,
    }),
  );
}

@Module({ providers: [StubTenantBrands], exports: [StubTenantBrands] })
class StubTenantBrandsModule {}

const readStored = jest.fn((tenantId: string, key: string) =>
  Promise.resolve(Buffer.from(`${tenantId}/${key}`)),
);

@Global()
@Module({
  providers: [{ provide: StorageService, useValue: { read: readStored } }],
  exports: [StorageService],
})
class StubStorageModule {}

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
        StubStorageModule,
        EmailNotificationsModule.forRoot({
          imports: [StubTenantBrandsModule],
          tenantBrandSource: StubTenantBrands,
        }),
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
      {
        event: 'council-session.convened',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilSessionConvocation',
      },
      {
        event: 'council-session.cancelled',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilSessionCancellation',
      },
      {
        event: 'council-session.signature-requested',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilMinutesSignatureRequest',
      },
      {
        event: 'council-session.signature-answered',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilMinutesSignatureReceipt',
      },
      {
        event: 'council-session.closed',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilSessionClosed',
      },
      {
        event: 'council-session.signature-declined',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendCouncilMinutesSignatureDeclined',
      },
      {
        event: 'sanction-notice.requested',
        channel: 'email',
        provider: 'EmailNotificationListener',
        handler: 'sendSanctionNotice',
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

  it('envía la activación de un consejero a nombre del conjunto e informa la entrega', async () => {
    const delivered = jest.fn();
    eventBus.subscribe('invitation.delivery-succeeded', delivered);

    await eventBus.emitAndWait('invitation.created', {
      ...invitationPayload,
      invitationId: 'inv-2',
      email: 'ana@lospinos.co',
      recipientName: 'Ana Gómez',
      audience: 'MEMBER',
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"Conjunto Los Pinos (tenant-1)" <no-reply@zewa.co>',
        replyTo: 'administracion@lospinos.co',
        to: ['ana@lospinos.co'],
        subject: expect.stringContaining('activa tu cuenta') as string,
        idempotencyKey: 'invitation-created/inv-2',
      }),
    );
    expect(delivered).toHaveBeenCalledWith(
      expect.objectContaining({ invitationId: 'inv-2' }),
    );
  });

  it('envía los correos del consejo a nombre del conjunto', async () => {
    await eventBus.emitAndWait('council-member.removed', {
      councilMemberId: 'member-1',
      email: 'ana@lospinos.co',
      memberName: 'Ana Gómez',
      tenantId: 'tenant-1',
      role: 'MIEMBRO',
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"Conjunto Los Pinos (tenant-1)" <no-reply@zewa.co>',
        replyTo: 'administracion@lospinos.co',
        to: ['ana@lospinos.co'],
        subject: expect.stringContaining('Conjunto Los Pinos') as string,
        idempotencyKey: 'council-member-removed/member-1',
      }),
    );
  });

  it('envía el correo del expediente con sus PDF e informa la entrega', async () => {
    const delivered = jest.fn();
    eventBus.subscribe('sanction-notice.delivery-succeeded', delivered);

    await eventBus.emitAndWait('sanction-notice.requested', {
      notificationId: 'notice-1',
      tenantId: 'tenant-1',
      to: { name: 'Ana Gómez', email: 'ana@lospinos.co' },
      content: {
        subject: 'Citación a descargos',
        title: 'Citación a descargos',
        blocks: [{ kind: 'field', label: 'Expediente', value: 'LP-IPA-1' }],
      },
      attachments: [{ storageKey: 'citacion.pdf', fileName: 'Citación.pdf' }],
      idempotencyKey: 'sanction-notice/notice-1',
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: '"Conjunto Los Pinos (tenant-1)" <no-reply@zewa.co>',
        to: ['ana@lospinos.co'],
        attachments: [
          {
            filename: 'Citación.pdf',
            content: Buffer.from('tenant-1/citacion.pdf'),
          },
        ],
        text: expect.stringContaining('Expediente: LP-IPA-1') as string,
      }),
    );
    expect(delivered).toHaveBeenCalledWith(
      expect.objectContaining({ notificationId: 'notice-1' }),
    );
  });

  it('la recuperación de contraseña sigue saliendo a nombre de ZEWA', async () => {
    await eventBus.emitAndWait('password-reset.requested', {
      resetId: 'reset-2',
      email: 'residente@lospinos.co',
      resetToken: 'xyz',
      expiresAt: new Date('2026-12-01T15:00:00Z'),
      audience: 'RESIDENT',
      tenantName: 'Conjunto Los Pinos',
    });

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'ZEWA <no-reply@zewa.co>',
        replyTo: 'soporte@zewa.co',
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
