import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { nullableBigintTransformer } from '../../../shared/database/transformers';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import type { CouncilSessionConvocation } from './council-session-convocation.entity';

export enum CouncilSessionKind {
  Ordinary = 'ORDINARY',
  Extraordinary = 'EXTRAORDINARY',
}

/**
 * `CONVENED` (con convocatoria) o `AWAITING_MINUTES` (sin ella) →
 * `MINUTES_LOADED` → `COLLECTING_SIGNATURES` → `CLOSED`. Solo una sesión
 * convocada se cancela. `CLOSED` y `CANCELLED` son terminales.
 */
export enum CouncilSessionStatus {
  Convened = 'CONVENED',
  AwaitingMinutes = 'AWAITING_MINUTES',
  MinutesLoaded = 'MINUTES_LOADED',
  CollectingSignatures = 'COLLECTING_SIGNATURES',
  Closed = 'CLOSED',
  Cancelled = 'CANCELLED',
}

export const COUNCIL_SESSION_MINUTES_CODE_UNIQUE =
  'UQ_council_sessions_minutes_code';

export const COUNCIL_SESSION_LIMITS = {
  cancellationReason: 500,
  minutesCode: 30,
  minutesKey: 512,
  minutesFileName: 255,
} as const;

export const COUNCIL_SESSION_CLOSED_CHECK = 'CHK_council_sessions_closed';

/**
 * Sesión del Consejo de administración. El número del acta (`minutes_*`) se
 * asigna al cargarla y se guarda: cambiar la configuración del consecutivo
 * no altera las actas ya numeradas. Al cerrarse guarda el acta firmada
 * (`signed_minutes_*`): el acta cargada más la hoja de firmas.
 */
@Entity('council_sessions')
@Check(
  COUNCIL_SESSION_CLOSED_CHECK,
  `("status" = 'CLOSED' AND "signed_minutes_key" IS NOT NULL AND "signed_minutes_file_name" IS NOT NULL AND "signed_minutes_size_bytes" IS NOT NULL AND "signed_minutes_sha256" IS NOT NULL AND "closed_at" IS NOT NULL) OR ("status" <> 'CLOSED' AND "signed_minutes_key" IS NULL AND "signed_minutes_file_name" IS NULL AND "signed_minutes_size_bytes" IS NULL AND "signed_minutes_sha256" IS NULL AND "closed_at" IS NULL)`,
)
@Index(COUNCIL_SESSION_MINUTES_CODE_UNIQUE, ['tenantId', 'minutesCode'], {
  unique: true,
  where: `"minutes_code" IS NOT NULL`,
})
export class CouncilSession extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_council_sessions_tenant',
  })
  tenant?: Tenant;

  @Column({ name: 'held_at', type: 'timestamptz' })
  heldAt: Date;

  @Column({
    type: 'enum',
    enum: CouncilSessionKind,
    enumName: 'council_session_kind',
  })
  kind: CouncilSessionKind;

  @Column({ type: 'boolean' })
  convened: boolean;

  @Column({
    type: 'enum',
    enum: CouncilSessionStatus,
    enumName: 'council_session_status',
  })
  status: CouncilSessionStatus;

  @OneToOne('CouncilSessionConvocation', 'session')
  convocation?: CouncilSessionConvocation | null;

  @Column({ name: 'minutes_year', type: 'integer', nullable: true })
  minutesYear: number | null;

  @Column({ name: 'minutes_number', type: 'integer', nullable: true })
  minutesNumber: number | null;

  @Column({
    name: 'minutes_code',
    type: 'varchar',
    length: COUNCIL_SESSION_LIMITS.minutesCode,
    nullable: true,
  })
  minutesCode: string | null;

  @Column({
    name: 'minutes_key',
    type: 'varchar',
    length: COUNCIL_SESSION_LIMITS.minutesKey,
    nullable: true,
  })
  minutesKey: string | null;

  @Column({
    name: 'minutes_file_name',
    type: 'varchar',
    length: COUNCIL_SESSION_LIMITS.minutesFileName,
    nullable: true,
  })
  minutesFileName: string | null;

  @Column({
    name: 'minutes_size_bytes',
    type: 'bigint',
    nullable: true,
    transformer: nullableBigintTransformer,
  })
  minutesSizeBytes: number | null;

  @Column({
    name: 'minutes_sha256',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  minutesSha256: string | null;

  @Column({ name: 'minutes_uploaded_at', type: 'timestamptz', nullable: true })
  minutesUploadedAt: Date | null;

  @Column({ name: 'minutes_uploaded_by_id', type: 'uuid', nullable: true })
  minutesUploadedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'minutes_uploaded_by_id',
    foreignKeyConstraintName: 'FK_council_sessions_minutes_uploaded_by',
  })
  minutesUploadedBy?: User | null;

  /** Acta firmada: el acta cargada más la hoja de firmas, en un solo PDF. */
  @Column({
    name: 'signed_minutes_key',
    type: 'varchar',
    length: COUNCIL_SESSION_LIMITS.minutesKey,
    nullable: true,
  })
  signedMinutesKey: string | null;

  @Column({
    name: 'signed_minutes_file_name',
    type: 'varchar',
    length: COUNCIL_SESSION_LIMITS.minutesFileName,
    nullable: true,
  })
  signedMinutesFileName: string | null;

  @Column({
    name: 'signed_minutes_size_bytes',
    type: 'bigint',
    nullable: true,
    transformer: nullableBigintTransformer,
  })
  signedMinutesSizeBytes: number | null;

  @Column({
    name: 'signed_minutes_sha256',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  signedMinutesSha256: string | null;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({
    name: 'cancellation_reason',
    type: 'varchar',
    length: COUNCIL_SESSION_LIMITS.cancellationReason,
    nullable: true,
  })
  cancellationReason: string | null;

  @Column({ name: 'cancelled_at', type: 'timestamptz', nullable: true })
  cancelledAt: Date | null;

  @Column({ name: 'created_by_id', type: 'uuid', nullable: true })
  createdById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'created_by_id',
    foreignKeyConstraintName: 'FK_council_sessions_created_by',
  })
  createdBy?: User | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
