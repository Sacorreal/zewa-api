import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { COUNCIL_MEMBER_LIMITS } from './council-member.entity';

/**
 * Configuración del consejo de administración de un conjunto (una fila por
 * tenant, que es también su llave primaria). El correo de notificaciones es
 * el buzón colectivo del consejo: lo que se comunica al consejo como órgano
 * va a esa dirección, no a cada miembro por separado.
 */
@Entity('council_settings')
export class CouncilSettings {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @OneToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_council_settings_tenant',
  })
  tenant?: Tenant;

  /** `null`: el conjunto aún no registra un correo para el consejo. */
  @Column({
    name: 'notification_email',
    type: 'varchar',
    length: COUNCIL_MEMBER_LIMITS.email,
    nullable: true,
  })
  notificationEmail: string | null;

  @Column({ name: 'updated_by', type: 'uuid' })
  updatedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'updated_by',
    foreignKeyConstraintName: 'FK_council_settings_updated_by',
  })
  updatedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
