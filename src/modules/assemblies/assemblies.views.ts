import type { AssemblyDocumentType } from './entities/assembly-document.entity';
import type { AssemblyUploadStatus } from './entities/assembly-upload.entity';
import type { AssemblyStatus, AssemblyType } from './entities/assembly.entity';

/** Identificación de la asamblea, sin sus archivos. */
export interface AssemblySummaryView {
  id: string;
  code: string;
  type: AssemblyType;
  heldOn: string;
  status: AssemblyStatus;
}

export interface AssemblyView extends AssemblySummaryView {
  documentCount: number;
  createdAt: Date;
  closedAt: Date | null;
}

/** Datos comunes de un archivo del expediente. */
export interface UploadedFileView {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  uploadStatus: AssemblyUploadStatus;
  uploadedAt: Date;
  /** URL prefirmada y temporal; solo para archivos verificados. */
  url: string | null;
}

export interface AssemblyDocumentView extends UploadedFileView {
  type: AssemblyDocumentType;
  name: string;
}

/** Poder de un inmueble; de solo lectura una vez verificado. */
export interface AssemblyProxyView extends UploadedFileView {
  propertyId: string;
  section: string | null;
  unit: string;
}

export interface AssemblyDetailView extends AssemblyView {
  documents: AssemblyDocumentView[];
  /** Ordenados por agrupación y unidad. */
  proxies: AssemblyProxyView[];
  /** Etiquetas de los obligatorios que faltan para poder cerrar. */
  missingRequired: string[];
}

export interface UploadTargetView {
  /** Id del documento o del poder reservado. */
  id: string;
  uploadUrl: string;
  /** El `PUT` debe enviar exactamente este `Content-Type` (va en la firma). */
  contentType: string;
}
