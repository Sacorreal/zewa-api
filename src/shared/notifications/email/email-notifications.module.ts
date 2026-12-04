import {
  type DynamicModule,
  type ModuleMetadata,
  Module,
  type Provider,
  type Type,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvReader } from '../../config/env-reader';
import { TenantEmailBrandSource } from './contracts/email-branding';
import { EmailProvider } from './contracts/email-provider';
import type { EmailOptions } from './contracts/email.types';
import { buildEmailOptions } from './email.config';
import { EmailService } from './email.service';
import { EMAIL_OPTIONS } from './email.tokens';
import { EmailNotificationListener } from './listeners/email-notification.listener';
import { createEmailProvider } from './providers/email-provider.factory';

const envReaderFrom =
  (config: ConfigService): EnvReader =>
  (key) =>
    config.get<unknown>(key);

const EMAIL_CHANNEL_PROVIDERS: Provider[] = [
  {
    provide: EMAIL_OPTIONS,
    inject: [ConfigService],
    useFactory: (config: ConfigService): EmailOptions =>
      buildEmailOptions(envReaderFrom(config)),
  },
  {
    provide: EmailProvider,
    inject: [EMAIL_OPTIONS, ConfigService],
    useFactory: (options: EmailOptions, config: ConfigService) =>
      createEmailProvider(options.provider, envReaderFrom(config)),
  },
  EmailService,
  EmailNotificationListener,
];

export interface EmailNotificationsModuleOptions {
  /** Módulos que proveen la implementación de `tenantBrandSource`. */
  imports: ModuleMetadata['imports'];
  /** Implementación (exportada por `imports`) de la identidad de los conjuntos. */
  tenantBrandSource: Type<TenantEmailBrandSource>;
}

/**
 * Canal de notificaciones por correo: escucha eventos del bus y los envía.
 * No exporta nada: para notificar, se emite un evento. La identidad de los
 * conjuntos se inyecta en `forRoot` para no depender de los módulos de dominio.
 */
@Module({})
export class EmailNotificationsModule {
  static forRoot({
    imports,
    tenantBrandSource,
  }: EmailNotificationsModuleOptions): DynamicModule {
    return {
      module: EmailNotificationsModule,
      imports,
      providers: [
        ...EMAIL_CHANNEL_PROVIDERS,
        { provide: TenantEmailBrandSource, useExisting: tenantBrandSource },
      ],
    };
  }
}
