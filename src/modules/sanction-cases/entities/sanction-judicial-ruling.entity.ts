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

export enum JudicialRulingOutcome {
  Confirms = 'CONFIRMS',
  Annuls = 'ANNULS',
}

/** Fallo del juez civil sobre la impugnación (uno por proceso, inmutable). */
@Entity('sanction_judicial_rulings')
@Unique('UQ_sanction_judicial_rulings_process', ['sanctionProcessId'])
export class SanctionJudicialRuling extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_sanction_judicial_rulings_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({
    type: 'enum',
    enum: JudicialRulingOutcome,
    enumName: 'judicial_ruling_outcome',
  })
  outcome: JudicialRulingOutcome;

  @Column({ name: 'attachment_id', type: 'uuid' })
  attachmentId: string;

  @ManyToOne(() => SanctionAttachment, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'attachment_id',
    foreignKeyConstraintName: 'FK_sanction_judicial_rulings_attachment',
  })
  attachment?: SanctionAttachment;

  @Column({ name: 'recorded_by', type: 'uuid' })
  recordedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'recorded_by',
    foreignKeyConstraintName: 'FK_sanction_judicial_rulings_recorded_by',
  })
  recordedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
