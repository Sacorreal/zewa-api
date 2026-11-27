import type {
  AssemblyDocumentType,
  AssemblyUploadStatus,
} from './entities/assembly-document.entity';
import type { AssemblyStatus, AssemblyType } from './entities/assembly.entity';

export interface AssemblyView {
  id: string;
  code: string;
  type: AssemblyType;
  heldOn: string;
  status: AssemblyStatus;
  documentCount: number;
  createdAt: Date;
  closedAt: Date | null;
}

export interface AssemblyDocumentView {
  id: string;
  type: AssemblyDocumentType;
  name: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadStatus: AssemblyUploadStatus;
  uploadedAt: Date;
  /** URL prefirmada y temporal; solo para documentos verificados. */
  url: string | null;
}

export interface AssemblyDetailView extends AssemblyView {
  documents: AssemblyDocumentView[];
  /** Etiquetas de los obligatorios que faltan para poder cerrar. */
  missingRequired: string[];
}

export interface DocumentUploadTargetView {
  documentId: string;
  uploadUrl: string;
  /** El `PUT` debe enviar exactamente este `Content-Type` (va en la firma). */
  contentType: string;
}
