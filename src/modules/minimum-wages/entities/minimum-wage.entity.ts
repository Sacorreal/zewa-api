import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { numericTransformer } from '../../../shared/database/transformers';
import { User } from '../../users/entities/user.entity';
import { MINIMUM_WAGE_LIMITS } from '../minimum-wage.rules';

/**
 * Salario mínimo mensual legal vigente (SMMLV) de un año. Es un valor global
 * del contexto de ZEWA (sin `tenant_id`): lo registra el SUPERADMIN y lo usa
 * el tasador cuando una regla expresa la multa en salarios mínimos.
 */
@Entity('minimum_wages')
export class MinimumWage {
  @PrimaryColumn({ type: 'smallint' })
  year: number;

  /** Pesos enteros. */
  @Column({
    type: 'numeric',
    precision: MINIMUM_WAGE_LIMITS.amountDigits,
    scale: 0,
    transformer: numericTransformer,
  })
  amount: number;

  @Column({ name: 'updated_by', type: 'uuid' })
  updatedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'updated_by',
    foreignKeyConstraintName: 'FK_minimum_wages_updated_by',
  })
  updatedBy?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
