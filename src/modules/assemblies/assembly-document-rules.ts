import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  assertFileAllowed,
  type FileFormat,
  type FileRule,
  type FileSpec,
  GB,
  MB,
} from './assembly-file-rules';
import { AssemblyDocumentType } from './entities/assembly-document.entity';

const WORD_MIME = [
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];
const PDF_OR_WORD: FileFormat = {
  description: 'PDF o Word',
  mimeTypes: ['application/pdf', ...WORD_MIME],
  extensions: ['pdf', 'doc', 'docx'],
};
const PDF_WORD_OR_IMAGE: FileFormat = {
  description: 'PDF, Word o imagen (JPG, PNG)',
  mimeTypes: ['application/pdf', ...WORD_MIME, 'image/jpeg', 'image/png'],
  extensions: ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'],
};
const PDF_OR_SPREADSHEET: FileFormat = {
  description: 'PDF, Excel o CSV',
  mimeTypes: [
    'application/pdf',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
  ],
  extensions: ['pdf', 'xls', 'xlsx', 'csv'],
};
const AUDIO_OR_VIDEO: FileFormat = {
  description: 'audio o video',
  mimePrefixes: ['audio/', 'video/'],
  extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi', 'mp3', 'm4a', 'wav', 'ogg'],
};

export interface AssemblyDocumentRule extends FileRule {
  required: boolean;
  multiple: boolean;
  /** El anexo se identifica con un nombre que da el administrador. */
  requiresName: boolean;
}

type UploadableType = Exclude<
  AssemblyDocumentType,
  AssemblyDocumentType.ProxiesMerged
>;

/**
 * Única fuente de las reglas del expediente: agregar un tipo = una entrada aquí.
 * Los poderes no están aquí: se registran por inmueble (`assembly-proxy-rules.ts`).
 */
export const ASSEMBLY_DOCUMENT_RULES: Readonly<
  Record<UploadableType, AssemblyDocumentRule>
> = {
  [AssemblyDocumentType.Convocation]: {
    label: 'Convocatoria asamblea',
    required: true,
    multiple: false,
    maxBytes: 20 * MB,
    format: PDF_WORD_OR_IMAGE,
    requiresName: false,
  },
  [AssemblyDocumentType.Attendance]: {
    label: 'Matriz listado de asistencia',
    required: true,
    multiple: false,
    maxBytes: 20 * MB,
    format: PDF_OR_SPREADSHEET,
    requiresName: false,
  },
  [AssemblyDocumentType.Minutes]: {
    label: 'Acta de asamblea',
    required: true,
    multiple: false,
    maxBytes: 20 * MB,
    format: PDF_OR_WORD,
    requiresName: false,
  },
  [AssemblyDocumentType.AuditReport]: {
    label: 'Informe revisoría fiscal',
    required: false,
    multiple: false,
    maxBytes: 20 * MB,
    format: PDF_OR_WORD,
    requiresName: false,
  },
  [AssemblyDocumentType.Recording]: {
    label: 'Grabaciones de la sesión',
    required: false,
    multiple: true,
    maxBytes: 5 * GB,
    format: AUDIO_OR_VIDEO,
    requiresName: false,
  },
  [AssemblyDocumentType.Annex]: {
    label: 'Anexos',
    required: false,
    multiple: true,
    maxBytes: 20 * MB,
    format: null,
    requiresName: true,
  },
};

export const PROXIES_MERGED_LABEL = 'Poderes unificados';

export const UPLOADABLE_DOCUMENT_TYPES = Object.keys(
  ASSEMBLY_DOCUMENT_RULES,
) as UploadableType[];

export function isUploadableType(
  type: AssemblyDocumentType,
): type is UploadableType {
  return type in ASSEMBLY_DOCUMENT_RULES;
}

export interface DocumentFileSpec extends FileSpec {
  /** Solo para anexos. */
  name?: string;
}

/**
 * Valida que el archivo se pueda agregar al expediente: tipo cargable,
 * cantidad, formato, tamaño y nombre del anexo. Devuelve el nombre que tendrá.
 */
export function assertCanAdd(
  type: AssemblyDocumentType,
  uploadedTypes: readonly AssemblyDocumentType[],
  file: DocumentFileSpec,
): string {
  if (!isUploadableType(type)) {
    throw new BadRequestException(
      'Ese tipo de documento lo genera el sistema.',
    );
  }
  const rule = ASSEMBLY_DOCUMENT_RULES[type];

  if (!rule.multiple && uploadedTypes.includes(type)) {
    throw new ConflictException(
      `El expediente ya tiene «${rule.label}»; solo admite uno.`,
    );
  }
  assertFileAllowed(rule, file);

  const name = file.name?.trim();
  if (rule.requiresName) {
    if (!name) {
      throw new BadRequestException('Escribe el nombre del anexo.');
    }
    return name;
  }
  return rule.label;
}

/** Etiquetas de los documentos obligatorios que aún no están en el expediente. */
export function missingRequired(
  uploadedTypes: readonly AssemblyDocumentType[],
): string[] {
  return UPLOADABLE_DOCUMENT_TYPES.filter(
    (type) =>
      ASSEMBLY_DOCUMENT_RULES[type].required && !uploadedTypes.includes(type),
  ).map((type) => ASSEMBLY_DOCUMENT_RULES[type].label);
}
