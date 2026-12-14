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
import { CouncilMember } from '../../council/entities/council-member.entity';
import { Membership } from '../../users/entities/membership.entity';
import { CouncilSession } from './council-session.entity';

export enum InvitationResponse {
  Pending = 'PENDING',
  Accepted = 'ACCEPTED',
  Declined = 'DECLINED',
}

export const INVITEE_LIMITS = { name: 201, email: 254, comment: 1000 } as const;

export const INVITEE_MEMBER_UNIQUE = 'UQ_council_session_invitees_member';
export const INVITEE_TOKEN_UNIQUE = 'UQ_council_session_invitees_token_hash';

/**
 * Miembro del consejo convocado a una sesión y su respuesta de asistencia.
 * Nombre y correo se copian al convocar, para que el registro sobreviva a
 * cambios en el censo o en el consejo. El enlace vence a la hora de la sesión
 * y no se consume: la respuesta se puede cambiar hasta entonces.
 */
@Entity('council_session_invitees')
@Index(INVITEE_MEMBER_UNIQUE, ['sessionId', 'councilMemberId'], {
  unique: true,
})
@Index(INVITEE_TOKEN_UNIQUE, ['tokenHash'], {
  unique: true,
  where: `"token_hash" IS NOT NULL`,
})
export class CouncilSessionInvitee extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'session_id', type: 'uuid' })
  sessionId: string;

  @ManyToOne(() => CouncilSession, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'session_id',
    foreignKeyConstraintName: 'FK_council_session_invitees_session',
  })
  session?: CouncilSession;

  @Column({ name: 'council_member_id', type: 'uuid' })
  councilMemberId: string;

  @ManyToOne(() => CouncilMember, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'council_member_id',
    foreignKeyConstraintName: 'FK_council_session_invitees_council_member',
  })
  councilMember?: CouncilMember;

  @Column({ name: 'membership_id', type: 'uuid', nullable: true })
  membershipId: string | null;

  @ManyToOne(() => Membership, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'membership_id',
    foreignKeyConstraintName: 'FK_council_session_invitees_membership',
  })
  membership?: Membership | null;

  @Column({ name: 'member_name', type: 'varchar', length: INVITEE_LIMITS.name })
  memberName: string;

  @Column({
    name: 'member_email',
    type: 'varchar',
    length: INVITEE_LIMITS.email,
  })
  memberEmail: string;

  @Column({
    type: 'enum',
    enum: InvitationResponse,
    enumName: 'council_session_invitation_response',
    default: InvitationResponse.Pending,
  })
  response: InvitationResponse;

  @Column({ name: 'responded_at', type: 'timestamptz', nullable: true })
  respondedAt: Date | null;

  @Column({
    type: 'varchar',
    length: INVITEE_LIMITS.comment,
    nullable: true,
  })
  comment: string | null;

  /** SHA-256 del enlace vigente; `null` si la sesión se canceló o ya no admite respuestas. */
  @Column({ name: 'token_hash', type: 'varchar', length: 64, nullable: true })
  tokenHash: string | null;

  @Column({ name: 'token_expires_at', type: 'timestamptz', nullable: true })
  tokenExpiresAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
