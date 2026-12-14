import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { bigintTransformer } from '../../../shared/database/transformers';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { User } from '../../users/entities/user.entity';

/** Quién aporta el archivo y para qué. */
export enum SanctionAttachmentOrigin {
  /** Prueba que adjunta el administrador al abrir el proceso. */
  AdminEvidence = 'ADMIN_EVIDENCE',
  /** Pruebas de los descargos (formulario público). */
  Defense = 'DEFENSE',
  /** Soportes del recurso de reposición (formulario público). */
  Appeal = 'APPEAL',
  /** Documentos que sustentan una decisión del Consejo. */
  CouncilSupport = 'COUNCIL_SUPPORT',
  /** Documentos del proceso judicial y soporte del fallo. */
  Judicial = 'JUDICIAL',
  /** Soporte firmado o foto de una notificación física. */
  PhysicalNotice = 'PHYSICAL_NOTICE',
  /** PSC: acta de la audiencia de conciliación o escrito de renuncia, que carga el comité. */
  ConciliationRecord = 'CONCILIATION_RECORD',
}

export enum SanctionUploadStatus {
  Pending = 'PENDING',
  Uploaded = 'UPLOADED',
}

export const SANCTION_ATTACHMENT_LIMITS = {
  fileName: 255,
  contentType: 120,
  maxBytes: 20 * 1024 * 1024,
  perOrigin: 10,
} as const;

/** Archivo del expediente; se sube directo al storage (reservar → `PUT` → confirmar). */
@Entity('sanction_attachments')
@Index('IDX_sanction_attachments_process', ['sanctionProcessId', 'origin'])
export class SanctionAttachment extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_sanction_attachments_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({
    type: 'enum',
    enum: SanctionAttachmentOrigin,
    enumName: 'sanction_attachment_origin',
  })
  origin: SanctionAttachmentOrigin;

  @Column({ name: 'storage_key', type: 'text' })
  storageKey: string;

  @Column({
    name: 'file_name',
    type: 'varchar',
    length: SANCTION_ATTACHMENT_LIMITS.fileName,
  })
  fileName: string;

  @Column({
    name: 'content_type',
    type: 'varchar',
    length: SANCTION_ATTACHMENT_LIMITS.contentType,
  })
  contentType: string;

  @Column({
    name: 'size_bytes',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  sizeBytes: number;

  @Column({
    name: 'upload_status',
    type: 'enum',
    enum: SanctionUploadStatus,
    enumName: 'sanction_upload_status',
    default: SanctionUploadStatus.Pending,
  })
  uploadStatus: SanctionUploadStatus;

  /** `null`: lo subió el propietario o el apoderado por el formulario público. */
  @Column({ name: 'uploaded_by', type: 'uuid', nullable: true })
  uploadedById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'uploaded_by',
    foreignKeyConstraintName: 'FK_sanction_attachments_uploaded_by',
  })
  uploadedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
