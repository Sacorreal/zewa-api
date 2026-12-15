import {
  LlmProvider,
  type LlmStructuredRequest,
  type LlmStructuredResult,
} from '../../src/shared/ai';
import type {
  EmailDeliveryResult,
  EmailMessage,
} from '../../src/shared/notifications/email/contracts/email.types';
import { EmailProvider } from '../../src/shared/notifications/email/contracts/email-provider';
import type {
  ObjectMetadata,
  PutObjectInput,
} from '../../src/shared/storage/contracts/storage.types';
import { StorageProvider } from '../../src/shared/storage/contracts/storage-provider';

/** Storage en memoria: evita depender de DigitalOcean Spaces en las pruebas. */
export class InMemoryStorageProvider extends StorageProvider {
  readonly objects = new Map<string, PutObjectInput>();

  private failingPut: ((key: string) => boolean) | null = null;

  /** Hace fallar la próxima subida cuya key cumpla la condición (simula una caída). */
  failNextPut(matches: (key: string) => boolean): void {
    this.failingPut = matches;
  }

  putObject(input: PutObjectInput): Promise<void> {
    if (this.failingPut?.(input.key)) {
      this.failingPut = null;
      return Promise.reject(new Error('Storage no disponible (simulado).'));
    }
    this.objects.set(input.key, input);
    return Promise.resolve();
  }

  deleteObject(key: string): Promise<void> {
    this.objects.delete(key);
    return Promise.resolve();
  }

  objectExists(key: string): Promise<boolean> {
    return Promise.resolve(this.objects.has(key));
  }

  getSignedReadUrl(key: string): Promise<string> {
    return Promise.resolve(`https://signed.test/${key}`);
  }

  getPublicUrl(key: string): string {
    return `https://cdn.test/${key}`;
  }

  getSignedUploadUrl(key: string): Promise<string> {
    return Promise.resolve(`https://upload.test/${key}`);
  }

  headObject(key: string): Promise<ObjectMetadata | null> {
    const object = this.objects.get(key);
    return Promise.resolve(
      object
        ? { size: object.body.length, contentType: object.contentType }
        : null,
    );
  }

  getObject(key: string): Promise<Buffer> {
    const object = this.objects.get(key);
    if (!object) return Promise.reject(new Error(`No existe ${key}`));
    return Promise.resolve(object.body);
  }

  /** Simula el `PUT` que el navegador hace con la URL prefirmada. */
  putDirect(uploadUrl: string, body: Buffer, contentType: string): void {
    const key = uploadUrl.replace('https://upload.test/', '');
    this.objects.set(key, { key, body, contentType, visibility: 'private' });
  }
}

/** Buzón en memoria; `failNext` simula una caída del proveedor de correo. */
export class InMemoryEmailProvider extends EmailProvider {
  readonly sent: EmailMessage[] = [];
  private failuresPending = 0;

  private readonly failingAddresses = new Set<string>();

  failNext(times = 1): void {
    this.failuresPending = times;
  }

  /** Hace fallar solo el próximo correo a `address`: los envíos por `emit` no tienen orden fijo. */
  failNextTo(address: string): void {
    this.failingAddresses.add(address);
  }

  send(message: EmailMessage): Promise<EmailDeliveryResult> {
    const failingAddress = message.to.find((to) =>
      this.failingAddresses.has(to),
    );
    if (failingAddress) {
      this.failingAddresses.delete(failingAddress);
      return Promise.reject(new Error('Buzón del destinatario no disponible'));
    }
    if (this.failuresPending > 0) {
      this.failuresPending -= 1;
      return Promise.reject(new Error('Proveedor de correo no disponible'));
    }
    this.sent.push(message);
    return Promise.resolve({ messageId: `msg-${this.sent.length}` });
  }

  /** Token del enlace (`?token=`) del último correo enviado a `email`. */
  lastTokenFor(email: string): string {
    const message = [...this.sent]
      .reverse()
      .find(({ to }) => to.includes(email));
    const token = message?.text.match(/token=([\w-]+)/)?.[1];
    if (!token) throw new Error(`No hay correo con enlace enviado a ${email}`);
    return token;
  }

  /** Espera a que el buzón tenga `count` correos: los envíos por `emit` son asíncronos. */
  async waitForSent(count: number, timeoutMs = 2_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.sent.length < count) {
      if (Date.now() > deadline) {
        throw new Error(
          `Se esperaban ${count} correos y hay ${this.sent.length}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

/** Modelo de lenguaje simulado: guarda las peticiones y responde lo configurado. */
export class FakeLlmProvider extends LlmProvider {
  readonly requests: LlmStructuredRequest[] = [];
  private reply: () => Promise<unknown> = () => Promise.resolve({});

  respondWith(output: unknown): void {
    this.reply = () => Promise.resolve(output);
  }

  failWith(error: Error): void {
    this.reply = () => Promise.reject(error);
  }

  async generateStructured(
    request: LlmStructuredRequest,
  ): Promise<LlmStructuredResult> {
    this.requests.push(request);
    return {
      output: await this.reply(),
      provider: 'anthropic',
      model: 'modelo-de-prueba',
      usage: { inputTokens: 100, outputTokens: 50 },
    };
  }
}
