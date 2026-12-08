import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { nullableBigintTransformer } from '../../../shared/database/transformers';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Property } from '../../properties/entities/property.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import {
  SANCTION_ATTACHMENT_LIMITS,
  SanctionUploadStatus,
} from '../../sanction-cases/entities/sanction-attachment.entity';
import { CASE_FILE_LIMITS } from '../../sanction-cases/entities/sanction-case-file.entity';
import { IpaBatch } from './ipa-batch.entity';

export const IPA_BATCH_ITEM_UNIQUE = 'UQ_ipa_batch_items_property';

/**
 * Unidad del listado con su motivo y una prueba opcional (subida directa).
 * Al confirmar el listado, la prueba pasa al expediente como prueba de la
 * administración y `sanction_process_id` apunta al proceso abierto.
 */
@Entity('ipa_batch_items')
@Index(IPA_BATCH_ITEM_UNIQUE, ['batchId', 'propertyId'], { unique: true })
export class IpaBatchItem extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'batch_id', type: 'uuid' })
  batchId: string;

  @ManyToOne(() => IpaBatch, (batch) => batch.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'batch_id' })
  batch?: IpaBatch;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'property_id' })
  property?: Property;

  @Column({ type: 'varchar', length: CASE_FILE_LIMITS.reason })
  reason: string;

  @Column({ name: 'evidence_key', type: 'text', nullable: true })
  evidenceKey: string | null;

  @Column({
    name: 'evidence_file_name',
    type: 'varchar',
    length: SANCTION_ATTACHMENT_LIMITS.fileName,
    nullable: true,
  })
  evidenceFileName: string | null;

  @Column({
    name: 'evidence_content_type',
    type: 'varchar',
    length: SANCTION_ATTACHMENT_LIMITS.contentType,
    nullable: true,
  })
  evidenceContentType: string | null;

  @Column({
    name: 'evidence_size_bytes',
    type: 'bigint',
    nullable: true,
    transformer: nullableBigintTransformer,
  })
  evidenceSizeBytes: number | null;

  @Column({
    name: 'evidence_status',
    type: 'enum',
    enum: SanctionUploadStatus,
    enumName: 'sanction_upload_status',
    nullable: true,
  })
  evidenceStatus: SanctionUploadStatus | null;

  @Column({ name: 'sanction_process_id', type: 'uuid', nullable: true })
  sanctionProcessId: string | null;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'sanction_process_id' })
  sanctionProcess?: SanctionProcess;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
