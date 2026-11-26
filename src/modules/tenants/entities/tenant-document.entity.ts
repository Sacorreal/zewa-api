import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { User } from '../../users/entities/user.entity';
import { Tenant } from './tenant.entity';

export const TENANT_DOCUMENT_LIMITS = {
  name: 150,
  fileName: 255,
  contentType: 255,
} as const;

/**
 * Documento de referencia del conjunto (reglamento, manual de convivencia,
 * actas...) que sirve de contexto para el agente de IA. Se acepta cualquier
 * formato; el binario vive privado en el storage, nunca en BD.
 */
@Entity('tenant_documents')
export class TenantDocument extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant?: Tenant;

  /** Nombre que le da quien lo carga (p. ej. «Reglamento de propiedad horizontal»). */
  @Column({ type: 'varchar', length: TENANT_DOCUMENT_LIMITS.name })
  name: string;

  @Column({ name: 'storage_key', type: 'text' })
  storageKey: string;

  /** Nombre original del archivo, para mostrarlo y descargarlo. */
  @Column({
    name: 'file_name',
    type: 'varchar',
    length: TENANT_DOCUMENT_LIMITS.fileName,
  })
  fileName: string;

  @Column({
    name: 'content_type',
    type: 'varchar',
    length: TENANT_DOCUMENT_LIMITS.contentType,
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
