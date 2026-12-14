import {
  Check,
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
} from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { CouncilSession } from './council-session.entity';

export enum ConvocationModality {
  InPerson = 'IN_PERSON',
  Virtual = 'VIRTUAL',
}

export const CONVOCATION_LIMITS = {
  location: 300,
  meetingUrl: 2048,
  purpose: 2000,
} as const;

/**
 * Convocatoria de una sesión (solo si se envió). El `calendar_uid` es estable:
 * la cancelación retira el mismo evento del calendario de cada convocado.
 */
@Entity('council_session_convocations')
@Check(
  'CHK_council_session_convocations_modality',
  `("modality" = 'IN_PERSON' AND "location" IS NOT NULL AND "meeting_url" IS NULL) OR ("modality" = 'VIRTUAL' AND "meeting_url" IS NOT NULL AND "location" IS NULL)`,
)
export class CouncilSessionConvocation extends TenantScopedEntity {
  @PrimaryColumn({ name: 'session_id', type: 'uuid' })
  sessionId: string;

  @OneToOne(() => CouncilSession, (session) => session.convocation, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'session_id',
    foreignKeyConstraintName: 'FK_council_session_convocations_session',
  })
  session?: CouncilSession;

  @Column({
    type: 'enum',
    enum: ConvocationModality,
    enumName: 'council_session_modality',
  })
  modality: ConvocationModality;

  @Column({
    type: 'varchar',
    length: CONVOCATION_LIMITS.location,
    nullable: true,
  })
  location: string | null;

  @Column({
    name: 'meeting_url',
    type: 'varchar',
    length: CONVOCATION_LIMITS.meetingUrl,
    nullable: true,
  })
  meetingUrl: string | null;

  /** Objeto de la sesión. */
  @Column({ type: 'varchar', length: CONVOCATION_LIMITS.purpose })
  purpose: string;

  @Column({ name: 'calendar_uid', type: 'varchar', length: 255 })
  calendarUid: string;

  @Column({ name: 'sent_at', type: 'timestamptz' })
  sentAt: Date;
}
