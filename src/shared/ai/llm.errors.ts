/** La IA no está configurada en este ambiente (`AI_PROVIDER` vacío). */
export class LlmUnavailableError extends Error {
  override readonly name = 'LlmUnavailableError';

  constructor() {
    super('El análisis con IA no está configurado en este ambiente.');
  }
}

/** El proveedor falló (red, credenciales, cuota, error del servicio). */
export class LlmRequestError extends Error {
  override readonly name = 'LlmRequestError';

  constructor(provider: string, reason: string) {
    super(`El proveedor de IA '${provider}' falló: ${reason}`);
  }
}

/** El modelo se negó a responder. */
export class LlmRefusalError extends Error {
  override readonly name = 'LlmRefusalError';

  constructor(provider: string, detail?: string | null) {
    super(
      `El modelo de '${provider}' se negó a responder${detail ? `: ${detail}` : '.'}`,
    );
  }
}

/** La respuesta no es el JSON esperado (vacía, truncada o mal formada). */
export class LlmInvalidOutputError extends Error {
  override readonly name = 'LlmInvalidOutputError';

  constructor(reason: string) {
    super(`La respuesta del modelo no es válida: ${reason}`);
  }
}
