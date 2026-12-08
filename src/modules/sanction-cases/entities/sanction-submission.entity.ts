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

export enum SanctionSubmissionKind {
  Defense = 'DEFENSE',
  Appeal = 'APPEAL',
}

export const SANCTION_SUBMISSION_UNIQUE = 'UQ_sanction_submissions_kind';
export const SUBMISSION_STATEMENT_MAX_LENGTH = 10_000;

/**
 * Escrito del propietario o del apoderado por el formulario público: uno por
 * etapa e inmutable. Sus pruebas son los adjuntos de su mismo origen.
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

  @CreateDateColumn({ name: 'submitted_at', type: 'timestamptz' })
  submittedAt: Date;
}
