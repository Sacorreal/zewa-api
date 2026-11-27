import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type ValueTransformer,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { Assembly } from './assembly.entity';

export enum AssemblyDocumentType {
  Convocation = 'CONVOCATION',
  Attendance = 'ATTENDANCE',
  Proxy = 'PROXY',
  Minutes = 'MINUTES',
  AuditReport = 'AUDIT_REPORT',
  Recording = 'RECORDING',
  Annex = 'ANNEX',
  /** Generado al cerrar: reemplaza a los poderes individuales. */
  ProxiesMerged = 'PROXIES_MERGED',
}

/** `PENDING`: URL de subida entregada; `UPLOADED`: verificado y parte del expediente. */
export enum AssemblyUploadStatus {
  Pending = 'PENDING',
  Uploaded = 'UPLOADED',
}

export const ASSEMBLY_DOCUMENT_LIMITS = {
  name: 150,
  fileName: 255,
  contentType: 255,
} as const;

/** `bigint` llega como texto desde PostgreSQL; las grabaciones superan 2 GB. */
const bigintTransformer: ValueTransformer = {
  to: (value: number) => value,
  from: (value: string) => Number(value),
};

/** Documento del expediente de una asamblea; el binario vive privado en el storage. */
@Entity('assembly_documents')
@Index('IDX_assembly_documents_assembly', ['assemblyId'])
export class AssemblyDocument extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_assembly_documents_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'assembly_id', type: 'uuid' })
  assemblyId: string;

  @ManyToOne(() => Assembly, (assembly) => assembly.documents, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'assembly_id',
    foreignKeyConstraintName: 'FK_assembly_documents_assembly',
  })
  assembly?: Assembly;

  @Column({
    type: 'enum',
    enum: AssemblyDocumentType,
    enumName: 'assembly_document_type',
  })
  type: AssemblyDocumentType;

  /** Nombre del anexo o la etiqueta del tipo. */
  @Column({ type: 'varchar', length: ASSEMBLY_DOCUMENT_LIMITS.name })
  name: string;

  @Column({ name: 'storage_key', type: 'text' })
  storageKey: string;

  @Column({
    name: 'file_name',
    type: 'varchar',
    length: ASSEMBLY_DOCUMENT_LIMITS.fileName,
  })
  fileName: string;

  @Column({
    name: 'content_type',
    type: 'varchar',
    length: ASSEMBLY_DOCUMENT_LIMITS.contentType,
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
    enum: AssemblyUploadStatus,
    enumName: 'assembly_upload_status',
    default: AssemblyUploadStatus.Pending,
  })
  uploadStatus: AssemblyUploadStatus;

  @Column({ name: 'uploaded_by', type: 'uuid' })
  uploadedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'uploaded_by',
    foreignKeyConstraintName: 'FK_assembly_documents_uploaded_by',
  })
  uploadedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
