import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
} from 'typeorm';
import { SanctionAttachment } from '../../sanction-cases/entities/sanction-attachment.entity';
import { SanctionProcess } from '../../sanction-processes/entities/sanction-process.entity';
import { PscEvidenceKind, PSC_INCIDENT_LIMITS } from '../psc-incident';

/**
 * Tipo y descripción de una prueba del registro del hecho (`P1..`). El
 * archivo es un adjunto `ADMIN_EVIDENCE` del expediente; solo cambia mientras
 * el proceso está en REGISTRO (trigger `psc_evidence_guard`).
 */
@Entity('psc_evidence')
export class PscEvidence {
  @PrimaryColumn({ name: 'attachment_id', type: 'uuid' })
  attachmentId: string;

  @OneToOne(() => SanctionAttachment, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'attachment_id',
    foreignKeyConstraintName: 'FK_psc_evidence_attachment',
  })
  attachment?: SanctionAttachment;

  @Index('IDX_psc_evidence_process')
  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_psc_evidence_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({
    type: 'enum',
    enum: PscEvidenceKind,
    enumName: 'psc_evidence_kind',
  })
  kind: PscEvidenceKind;

  @Column({ type: 'varchar', length: PSC_INCIDENT_LIMITS.evidenceDescription })
  description: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
