import {
  Column,
  CreateDateColumn,
  PrimaryGeneratedColumn,
  type ValueTransformer,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';

/** `PENDING`: URL de subida entregada; `UPLOADED`: verificado y parte del expediente. */
export enum AssemblyUploadStatus {
  Pending = 'PENDING',
  Uploaded = 'UPLOADED',
}

export const ASSEMBLY_UPLOAD_LIMITS = {
  fileName: 255,
  contentType: 255,
} as const;

/** `bigint` llega como texto desde PostgreSQL; las grabaciones superan 2 GB. */
const bigintTransformer: ValueTransformer = {
  to: (value: number) => value,
  from: (value: string) => Number(value),
};

/**
 * Archivo del expediente de una asamblea que sube directo del navegador al
 * storage (privado). Lo comparten los documentos y los poderes; cada subclase
 * declara sus relaciones para nombrar sus llaves foráneas.
 */
export abstract class AssemblyUpload extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'assembly_id', type: 'uuid' })
  assemblyId: string;

  @Column({ name: 'storage_key', type: 'text' })
  storageKey: string;

  @Column({
    name: 'file_name',
    type: 'varchar',
    length: ASSEMBLY_UPLOAD_LIMITS.fileName,
  })
  fileName: string;

  @Column({
    name: 'content_type',
    type: 'varchar',
    length: ASSEMBLY_UPLOAD_LIMITS.contentType,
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

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

export const isUploaded = (upload: AssemblyUpload): boolean =>
  upload.uploadStatus === AssemblyUploadStatus.Uploaded;
