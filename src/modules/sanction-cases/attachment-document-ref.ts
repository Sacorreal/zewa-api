import type { StorageService } from '../../shared/storage';
import {
  type ContextDocumentRef,
  fingerprintOf,
} from '../ai-context/agent-context/agent-context.types';
import type { SanctionAttachment } from './entities/sanction-attachment.entity';

/** Adjunto del expediente como documento para un agente (lectura perezosa). */
export const attachmentDocumentRef = (
  storage: StorageService,
  attachment: SanctionAttachment,
  name = attachment.fileName,
): ContextDocumentRef => ({
  id: attachment.id,
  name,
  fileName: attachment.fileName,
  contentType: attachment.contentType,
  sizeBytes: attachment.sizeBytes,
  fingerprint: fingerprintOf(attachment.storageKey),
  read: () => storage.read(attachment.tenantId, attachment.storageKey),
});
