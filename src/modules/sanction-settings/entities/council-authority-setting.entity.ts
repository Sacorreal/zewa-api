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
import { COUNCIL_AUTHORITY_LIMITS } from '../council-authority';

/**
 * Facultad sancionatoria del Consejo vigente en el conjunto (una fila por
 * tenant). Sin fila, el conjunto no la ha registrado y no puede abrir
 * procesos PSC.
 */
@Entity('council_authority_settings')
export class CouncilAuthoritySetting {
  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @OneToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_council_authority_settings_tenant',
  })
  tenant?: Tenant;

  @Column({ type: 'varchar', length: COUNCIL_AUTHORITY_LIMITS.document })
  document: string;

  @Column({ type: 'varchar', length: COUNCIL_AUTHORITY_LIMITS.article })
  article: string;

  @Column({
    type: 'varchar',
    length: COUNCIL_AUTHORITY_LIMITS.numeral,
    nullable: true,
  })
  numeral: string | null;

  @Column({ name: 'updated_by', type: 'uuid' })
  updatedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'updated_by',
    foreignKeyConstraintName: 'FK_council_authority_settings_updated_by',
  })
  updatedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
