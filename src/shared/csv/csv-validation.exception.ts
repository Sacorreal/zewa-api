import { BadRequestException } from '@nestjs/common';

/** Error de una fila (o del archivo completo si no trae `line`). */
export interface CsvRowError {
  line?: number;
  column?: string;
  message: string;
}

/** Cuántos errores se devuelven como texto; el resto se resume. */
const MAX_LISTED_ERRORS = 100;

export function describeCsvError({ line, column, message }: CsvRowError) {
  const place = [line ? `Fila ${line}` : null, column ? `«${column}»` : null]
    .filter(Boolean)
    .join(', ');
  return place ? `${place}: ${message}` : message;
}

/**
 * La carga masiva es todo o nada: si una fila falla no se guarda nada y se
 * devuelven todos los errores (el primero de `message` es el resumen).
 */
export class CsvValidationException extends BadRequestException {
  constructor(readonly errors: CsvRowError[]) {
    const listed = errors.slice(0, MAX_LISTED_ERRORS).map(describeCsvError);
    const hidden = errors.length - listed.length;
    super({
      statusCode: 400,
      error: 'Bad Request',
      message: [
        errors.length === 1
          ? 'El archivo tiene 1 error; no se guardó ningún registro.'
          : `El archivo tiene ${errors.length} errores; no se guardó ningún registro.`,
        ...listed,
        ...(hidden > 0 ? [`… y ${hidden} errores más.`] : []),
      ],
    });
  }
}
