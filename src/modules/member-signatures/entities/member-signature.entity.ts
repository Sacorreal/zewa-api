import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { Membership } from '../../users/entities/membership.entity';

/**
 * Imagen PNG de la firma de una persona en un conjunto (opcional). La hoja
 * de firmas de un acta copia la imagen al firmar, así que cambiarla después
 * no altera documentos ya firmados.
 */
@Entity('member_signatures')
export class MemberSignature {
  @PrimaryColumn({ name: 'membership_id', type: 'uuid' })
  membershipId: string;

  @OneToOne(() => Membership, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'membership_id',
    foreignKeyConstraintName: 'FK_member_signatures_membership',
  })
  membership?: Membership;

  @Index('IDX_member_signatures_tenant')
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_member_signatures_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'image_key', type: 'varchar', length: 512 })
  imageKey: string;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
