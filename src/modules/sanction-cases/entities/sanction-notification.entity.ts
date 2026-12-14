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
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { SanctionDocument } from './sanction-document.entity';

export enum SanctionRecipientRole {
  Owner = 'OWNER',
  /** Arrendatario responsable del proceso de convivencia. */
  Lessee = 'LESSEE',
  Proxy = 'PROXY',
  /** Copia informativa al propietario cuando los responsables son arrendatarios. */
  OwnerCopy = 'OWNER_COPY',
  /** Copia informativa al apoderado del propietario. */
  ProxyCopy = 'PROXY_COPY',
  Council = 'COUNCIL',
  Administrator = 'ADMINISTRATOR',
  Accountant = 'ACCOUNTANT',
  /** Miembro vigente del comité de convivencia. */
  Committee = 'COMMITTEE',
  /** Parte afectada del hecho PSC: solo la invitación a conciliar y su cancelación. */
  AffectedParty = 'AFFECTED_PARTY',
}

/** Destinatarios cuya entrega cuenta como notificación del acto. */
export const PRINCIPAL_RECIPIENTS: readonly SanctionRecipientRole[] = [
  SanctionRecipientRole.Owner,
  SanctionRecipientRole.Lessee,
  SanctionRecipientRole.Proxy,
];

export enum SanctionDeliveryStatus {
  Pending = 'PENDING',
  Sent = 'SENT',
  Failed = 'FAILED',
}

/** Un correo del expediente a un destinatario, con su resultado de entrega. */
@Entity('sanction_notifications')
@Index('IDX_sanction_notifications_process', ['sanctionProcessId', 'createdAt'])
export class SanctionNotification extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_sanction_notifications_process',
  })
  sanctionProcess?: SanctionProcess;

  /** Acto notificado; `null` en avisos sin documento. */
  @Column({ name: 'document_id', type: 'uuid', nullable: true })
  documentId: string | null;

  @ManyToOne(() => SanctionDocument, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'document_id',
    foreignKeyConstraintName: 'FK_sanction_notifications_document',
  })
  document?: SanctionDocument;

  /** Tipo de mensaje (`SanctionMessageKind`). */
  @Column({ type: 'varchar', length: 40 })
  message: string;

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

  @Column({
    type: 'enum',
    enum: SanctionDeliveryStatus,
    enumName: 'sanction_delivery_status',
    default: SanctionDeliveryStatus.Pending,
  })
  status: SanctionDeliveryStatus;

  @Column({ name: 'failure_reason', type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ name: 'delivered_at', type: 'timestamptz', nullable: true })
  deliveredAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
