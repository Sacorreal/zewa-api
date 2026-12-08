import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import {
  SanctionProcess,
  SanctionProcessStatus,
} from '../../sanction-processes/entities/sanction-process.entity';
import { User } from '../../users/entities/user.entity';

/** Registro de cada cambio de estado de un expediente. Solo se insertan. */
@Entity('sanction_process_status_changes')
@Index('IDX_sanction_status_changes_process', [
  'sanctionProcessId',
  'createdAt',
])
export class SanctionProcessStatusChange extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_sanction_status_changes_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({
    name: 'from_status',
    type: 'enum',
    enum: SanctionProcessStatus,
    enumName: 'sanction_process_status',
  })
  fromStatus: SanctionProcessStatus;

  @Column({
    name: 'to_status',
    type: 'enum',
    enum: SanctionProcessStatus,
    enumName: 'sanction_process_status',
  })
  toStatus: SanctionProcessStatus;

  @Column({ type: 'varchar', length: 40 })
  action: string;

  /** `null`: lo hizo el sistema (temporizador o entrega de un correo). */
  @Column({ name: 'actor_user_id', type: 'uuid', nullable: true })
  actorUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'actor_user_id',
    foreignKeyConstraintName: 'FK_sanction_status_changes_actor',
  })
  actor?: User;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
