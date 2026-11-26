import { StreamableFile } from '@nestjs/common';

/** Respuesta de descarga para una plantilla o exportación CSV. */
export function csvAttachment(
  content: Buffer,
  fileName: string,
): StreamableFile {
  return new StreamableFile(content, {
    type: 'text/csv; charset=utf-8',
    disposition: `attachment; filename="${fileName}"`,
    length: content.length,
  });
}
