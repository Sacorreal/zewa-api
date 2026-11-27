import { Entity } from 'typeorm';
import { ContextDocumentEntity } from '../../context-documents/context-document.entity';

/**
 * Documento del contexto global de ZEWA (p. ej. «Ley 675 de 2001»): lo
 * administra el SUPERADMIN y lo consulta el agente de IA en todos los conjuntos.
 */
@Entity('platform_documents')
export class PlatformDocument extends ContextDocumentEntity {}
