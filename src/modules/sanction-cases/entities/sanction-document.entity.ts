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

/** Actos que expide el sistema en el expediente (cada uno con su plantilla). */
export enum SanctionDocumentKind {
  Summons = 'SUMMONS',
  SanctionResolutionWithDefense = 'SANCTION_RESOLUTION_WITH_DEFENSE',
  SanctionResolutionWithoutDefense = 'SANCTION_RESOLUTION_WITHOUT_DEFENSE',
  NoSanctionResolution = 'NO_SANCTION_RESOLUTION',
  AppealDismissed = 'APPEAL_DISMISSED',
  AppealGranted = 'APPEAL_GRANTED',
  ClosureExpiredTerms = 'CLOSURE_EXPIRED_TERMS',
  ClosureRevoked = 'CLOSURE_REVOKED',
  ClosurePaid = 'CLOSURE_PAID',
  AccountingOrder = 'ACCOUNTING_ORDER',
  /** PSC: auto de apertura, al confirmar la clasificación (paso 5.3). */
  PscOpeningOrder = 'PSC_OPENING_ORDER',
  /** PSC: auto de cierre por cumplimiento de la medida no pecuniaria (paso 5.7). */
  ClosureMeasureFulfilled = 'CLOSURE_MEASURE_FULFILLED',
  /** PSC: invitación a la audiencia de conciliación (paso 5.3.1). */
  ConciliationInvitation = 'CONCILIATION_INVITATION',
  /** PSC: auto de cierre por acuerdo de conciliación (paso 5.3.1). */
  ClosureConciliated = 'CLOSURE_CONCILIATED',
}

/** Documento PDF expedido. Inmutable: conserva las variables con que se generó. */
@Entity('sanction_documents')
@Index('IDX_sanction_documents_process', ['sanctionProcessId', 'createdAt'])
export class SanctionDocument extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'sanction_process_id', type: 'uuid' })
  sanctionProcessId: string;

  @ManyToOne(() => SanctionProcess, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'sanction_process_id',
    foreignKeyConstraintName: 'FK_sanction_documents_process',
  })
  sanctionProcess?: SanctionProcess;

  @Column({
    type: 'enum',
    enum: SanctionDocumentKind,
    enumName: 'sanction_document_kind',
  })
  kind: SanctionDocumentKind;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ name: 'storage_key', type: 'text' })
  storageKey: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255 })
  fileName: string;

  /** [FECHA DOCUMENTO]. */
  @Column({ name: 'issued_on', type: 'date' })
  issuedOn: string;

  /** Valores de las variables con que se generó. */
  @Column({ type: 'jsonb' })
  variables: Record<string, string>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
