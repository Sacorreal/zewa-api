import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { User } from '../../users/entities/user.entity';
import { SanctionAttachment } from './sanction-attachment.entity';
import { SanctionDocument } from './sanction-document.entity';

export enum PhysicalNoticeMethod {
  Personal = 'PERSONAL',
  Mailbox = 'MAILBOX',
  Reception = 'RECEPTION',
  PostedNotice = 'POSTED_NOTICE',
}

export const PHYSICAL_NOTICE_LIMITS = { receivedBy: 200 } as const;

/**
 * Notificación física de un documento (compartida con PSC). Si ningún correo
 * llegó a un destinatario principal, su fecha es la de notificación del acto.
 */
@Entity('sanction_physical_notices')
export class SanctionPhysicalNotice extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_sanction_physical_notices_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({ name: 'document_id', type: 'uuid' })
  documentId: string;

  @ManyToOne(() => SanctionDocument, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'document_id',
    foreignKeyConstraintName: 'FK_sanction_physical_notices_document',
  })
  document?: SanctionDocument;

  @Column({ name: 'notified_on', type: 'date' })
  notifiedOn: string;

  @Column({
    type: 'enum',
    enum: PhysicalNoticeMethod,
    enumName: 'physical_notice_method',
  })
  method: PhysicalNoticeMethod;

  @Column({
    name: 'received_by',
    type: 'varchar',
    length: PHYSICAL_NOTICE_LIMITS.receivedBy,
    nullable: true,
  })
  receivedBy: string | null;

  @Column({ name: 'attachment_id', type: 'uuid' })
  attachmentId: string;

  @ManyToOne(() => SanctionAttachment, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'attachment_id',
    foreignKeyConstraintName: 'FK_sanction_physical_notices_attachment',
  })
  attachment?: SanctionAttachment;

  @Column({ name: 'recorded_by', type: 'uuid' })
  recordedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'recorded_by',
    foreignKeyConstraintName: 'FK_sanction_physical_notices_recorded_by',
  })
  recordedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
