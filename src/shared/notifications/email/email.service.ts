import { Inject, Injectable, Logger } from '@nestjs/common';
import { EmailProvider } from './contracts/email-provider';
import type { EmailSender, RenderedEmail } from './contracts/email-template';
import { withDisplayName } from './email-address';
import type {
  EmailAttachment,
  EmailDeliveryResult,
  EmailOptions,
} from './contracts/email.types';
import { EMAIL_OPTIONS } from './email.tokens';

export interface SendEmailOptions {
  idempotencyKey?: string;
  attachments?: EmailAttachment[];
}

/**
 * Completa el mensaje con el remitente y lo entrega al proveedor. Un correo a
 * nombre de un conjunto sale desde la dirección configurada con el nombre del
 * conjunto y responde a su correo de contacto (o a ninguno).
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(
    private readonly provider: EmailProvider,
    @Inject(EMAIL_OPTIONS) private readonly options: EmailOptions,
  ) {}

  async send(
    to: string | string[],
    { sender, ...email }: RenderedEmail,
    { idempotencyKey, attachments }: SendEmailOptions = {},
  ): Promise<EmailDeliveryResult> {
    const result = await this.provider.send({
      ...email,
      ...this.addressing(sender),
      to: [to].flat(),
      attachments,
      idempotencyKey,
    });
    this.logger.log(
      `Correo '${email.subject}' entregado (${result.messageId})`,
    );
    return result;
  }

  private addressing(sender?: EmailSender): {
    from: string;
    replyTo?: string;
  } {
    if (!sender) {
      return { from: this.options.from, replyTo: this.options.replyTo };
    }
    return {
      from: withDisplayName(this.options.from, sender.name),
      replyTo: sender.replyTo ?? undefined,
    };
  }
}
