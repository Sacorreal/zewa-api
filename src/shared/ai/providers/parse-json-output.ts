import { LlmInvalidOutputError } from '../llm.errors';

/** Parsea el texto JSON devuelto por un proveedor. */
export function parseJsonOutput(text: string | null | undefined): unknown {
  if (!text?.trim()) throw new LlmInvalidOutputError('respuesta vacía');
  try {
    return JSON.parse(text);
  } catch {
    throw new LlmInvalidOutputError('el texto no es JSON');
  }
}
