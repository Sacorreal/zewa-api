import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../../shared/tenancy/tenant-scoped.entity';
import { SanctionRecipientRole } from '../../../sanction-cases/entities/sanction-notification.entity';
import { SanctionProcess } from '../../../sanction-processes/entities/sanction-process.entity';

export const WAIVER_TOKEN_HASH_UNIQUE =
  'UQ_psc_conciliation_waiver_links_token';

/**
 * [ENLACE RENUNCIA CONCILIACION]: un enlace de un solo uso por destinatario de
 * la invitación (responsables y sus apoderados, nunca la parte afectada).
 * Solo se guarda el sha256 del token; una nueva invitación reemplaza los
 * enlaces anteriores sin usar.
 */
@Entity('psc_conciliation_waiver_links')
@Index(WAIVER_TOKEN_HASH_UNIQUE, ['tokenHash'], { unique: true })
export class PscConciliationWaiverLink extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('IDX_psc_conciliation_waiver_links_process')
  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_psc_conciliation_waiver_links_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({ name: 'token_hash', type: 'varchar', length: 64 })
  tokenHash: string;

  @Column({
    name: 'recipient_role',
    type: 'enum',
    enum: SanctionRecipientRole,
    enumName: 'sanction_recipient_role',
  })
  recipientRole: SanctionRecipientRole;

  @Column({ name: 'recipient_name', type: 'varchar', length: 200 })
  recipientName: string;

  @Column({ name: 'recipient_email', type: 'varchar', length: 254 })
  recipientEmail: string;

  @Column({ name: 'used_at', type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  /** Reemplazado por la invitación de una reprogramación. */
  @Column({ name: 'superseded_at', type: 'timestamptz', nullable: true })
  supersededAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
