import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { User } from '../../users/entities/user.entity';
import { SanctionAttachment } from './sanction-attachment.entity';

export enum SanctionSubmissionKind {
  Defense = 'DEFENSE',
  Appeal = 'APPEAL',
}

/** Canal del escrito: el formulario público o la radicación en físico. */
export enum SanctionSubmissionChannel {
  Online = 'ONLINE',
  /** Radicado en la oficina y registrado por la administración (CA-19). */
  Physical = 'PHYSICAL',
}

export const SANCTION_SUBMISSION_UNIQUE = 'UQ_sanction_submissions_kind';
export const SUBMISSION_STATEMENT_MAX_LENGTH = 10_000;

/**
 * Escrito del investigado (o de su apoderado): por el formulario público o
 * radicado en físico y registrado por la administración. Uno por etapa e
 * inmutable. Sus pruebas son los adjuntos de su mismo origen.
 */
@Entity('sanction_submissions')
@Unique(SANCTION_SUBMISSION_UNIQUE, ['sanctionProcessId', 'kind'])
export class SanctionSubmission extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_sanction_submissions_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({
    type: 'enum',
    enum: SanctionSubmissionKind,
    enumName: 'sanction_submission_kind',
  })
  kind: SanctionSubmissionKind;

  /** [TEXTO DESCARGOS] o [TEXTO RECURSO]. */
  @Column({ type: 'text' })
  statement: string;

  @Column({
    type: 'enum',
    enum: SanctionSubmissionChannel,
    enumName: 'sanction_submission_channel',
    default: SanctionSubmissionChannel.Online,
  })
  channel: SanctionSubmissionChannel;

  /** Fecha de presentación (formulario) o de radicación (físico), en Colombia. */
  @Column({ name: 'filed_on', type: 'date' })
  filedOn: string;

  /** Quién registró el escrito físico; `null` si llegó por el formulario. */
  @Column({ name: 'recorded_by', type: 'uuid', nullable: true })
  recordedById: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'recorded_by',
    foreignKeyConstraintName: 'FK_sanction_submissions_recorded_by',
  })
  recordedBy?: User;

  /** Soporte escaneado del escrito físico. */
  @Column({ name: 'support_attachment_id', type: 'uuid', nullable: true })
  supportAttachmentId: string | null;

  @ManyToOne(() => SanctionAttachment, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'support_attachment_id',
    foreignKeyConstraintName: 'FK_sanction_submissions_support',
  })
  supportAttachment?: SanctionAttachment;

  /** Momento en que quedó registrado en el sistema. */
  @CreateDateColumn({ name: 'submitted_at', type: 'timestamptz' })
  submittedAt: Date;
}
