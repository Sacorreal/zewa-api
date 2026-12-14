import { type FileRule, MB, PDF } from '../../utils/files/file-rules';

/** Poder de representación de un inmueble: un PDF legible por inmueble y asamblea. */
export const ASSEMBLY_PROXY_RULE: FileRule = {
  label: 'Poder',
  maxBytes: 20 * MB,
  format: PDF,
};
