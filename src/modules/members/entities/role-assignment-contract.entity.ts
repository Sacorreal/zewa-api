import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { MembershipRole } from '../../users/entities/membership-role.entity';

export enum CounterpartyType {
  Person = 'PERSON',
  Company = 'COMPANY',
}

export const ROLE_CONTRACT_LIMITS = {
  counterpartyName: 200,
  counterpartyTaxId: 30,
  subject: 500,
  contractReference: 100,
  documentName: 255,
} as const;

/**
 * Contrato o nombramiento que respalda un rol (administrador, contador,
 * revisor fiscal, proveedor). Su vigencia es la de la asignación del rol.
 */
@Entity('role_assignment_contracts')
export class RoleAssignmentContract extends TenantScopedEntity {
  @PrimaryColumn({ name: 'membership_role_id', type: 'uuid' })
  membershipRoleId: string;

  @OneToOne(() => MembershipRole, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'membership_role_id',
    foreignKeyConstraintName: 'FK_role_assignment_contracts_assignment',
  })
  assignment?: MembershipRole;

  @Column({
    name: 'counterparty_type',
    type: 'enum',
    enum: CounterpartyType,
    enumName: 'contract_counterparty_type',
  })
  counterpartyType: CounterpartyType;

  @Column({
    name: 'counterparty_name',
    type: 'varchar',
    length: ROLE_CONTRACT_LIMITS.counterpartyName,
  })
  counterpartyName: string;

  @Column({
    name: 'counterparty_tax_id',
    type: 'varchar',
    length: ROLE_CONTRACT_LIMITS.counterpartyTaxId,
    nullable: true,
  })
  counterpartyTaxId: string | null;

  @Column({ type: 'varchar', length: ROLE_CONTRACT_LIMITS.subject })
  subject: string;

  @Column({
    name: 'contract_reference',
    type: 'varchar',
    length: ROLE_CONTRACT_LIMITS.contractReference,
    nullable: true,
  })
  contractReference: string | null;

  @Column({ name: 'document_key', type: 'text', nullable: true })
  documentKey: string | null;

  @Column({
    name: 'document_name',
    type: 'varchar',
    length: ROLE_CONTRACT_LIMITS.documentName,
    nullable: true,
  })
  documentName: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
