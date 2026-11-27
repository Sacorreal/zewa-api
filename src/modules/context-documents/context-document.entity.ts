import {
  Column,
  CreateDateColumn,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../users/entities/user.entity';
import {
  CONTEXT_DOCUMENT_LIMITS,
  type ContextDocumentRecord,
} from './context-document';

/**
 * Columnas de todo documento de contexto del agente de IA (de la plataforma o
 * de un conjunto). Se acepta cualquier formato; el binario vive privado en el
 * storage, nunca en BD.
 */
export abstract class ContextDocumentEntity implements ContextDocumentRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Nombre que le da quien lo carga (p. ej. «Ley 675 de 2001»). */
  @Column({ type: 'varchar', length: CONTEXT_DOCUMENT_LIMITS.name })
  name: string;

  @Column({ name: 'storage_key', type: 'text' })
  storageKey: string;

  /** Nombre original del archivo, para mostrarlo y descargarlo. */
  @Column({
    name: 'file_name',
    type: 'varchar',
    length: CONTEXT_DOCUMENT_LIMITS.fileName,
  })
  fileName: string;

  @Column({
    name: 'content_type',
    type: 'varchar',
    length: CONTEXT_DOCUMENT_LIMITS.contentType,
  })
  contentType: string;

  @Column({ name: 'size_bytes', type: 'integer' })
  sizeBytes: number;

  @Column({ name: 'uploaded_by', type: 'uuid' })
  uploadedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'uploaded_by' })
  uploadedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
