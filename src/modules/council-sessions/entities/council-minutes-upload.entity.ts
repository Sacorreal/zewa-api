import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryColumn,
} from 'typeorm';
import { bigintTransformer } from '../../../shared/database/transformers';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { User } from '../../users/entities/user.entity';
import {
  COUNCIL_SESSION_LIMITS,
  CouncilSession,
} from './council-session.entity';

/**
 * Subida del acta reservada y aún sin confirmar (una por sesión). Al
 * confirmarla, el archivo pasa a las columnas `minutes_*` de la sesión y la
 * reserva se borra; reservar de nuevo la reemplaza.
 */
@Entity('council_minutes_uploads')
export class CouncilMinutesUpload extends TenantScopedEntity {
  @PrimaryColumn({ name: 'session_id', type: 'uuid' })
  sessionId: string;

  @OneToOne(() => CouncilSession, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'session_id',
    foreignKeyConstraintName: 'FK_council_minutes_uploads_session',
  })
  session?: CouncilSession;

  @Column({
    name: 'storage_key',
    type: 'varchar',
    length: COUNCIL_SESSION_LIMITS.minutesKey,
  })
  storageKey: string;

  @Column({
    name: 'file_name',
    type: 'varchar',
    length: COUNCIL_SESSION_LIMITS.minutesFileName,
  })
  fileName: string;

  @Column({
    name: 'size_bytes',
    type: 'bigint',
    transformer: bigintTransformer,
  })
  sizeBytes: number;

  @Column({ name: 'reserved_by_id', type: 'uuid', nullable: true })
  reservedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'reserved_by_id',
    foreignKeyConstraintName: 'FK_council_minutes_uploads_reserved_by',
  })
  reservedBy?: User | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
