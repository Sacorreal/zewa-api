import { BadRequestException } from '@nestjs/common';
import { InvalidPdfError } from '../pdf';

/** Traduce un PDF dañado o cifrado a 400 con el nombre del archivo. */
export async function translateInvalidPdf<T>(
  operation: () => Promise<T>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    if (error instanceof InvalidPdfError) {
      throw new BadRequestException(error.message);
    }
    throw error;
  }
}
