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
import { User } from '../../users/entities/user.entity';
import { CouncilSession } from './council-session.entity';

/** Rol que la persona ocupó en esa sesión (independiente de su cargo permanente). */
export enum SessionRole {
  President = 'PRESIDENTE',
  Secretary = 'SECRETARIO',
  Councillor = 'CONSEJERO',
}

export enum SignerAnswer {
  Pending = 'PENDING',
  Signed = 'SIGNED',
  NotSigned = 'NOT_SIGNED',
}

export const SIGNER_LIMITS = {
  name: 201,
  email: 254,
  comment: 1000,
  ipAddress: 64,
  userAgent: 512,
  imageKey: 512,
} as const;

export const SIGNER_MEMBER_UNIQUE = 'UQ_council_session_signers_member';
export const SIGNER_TOKEN_UNIQUE = 'UQ_council_session_signers_token_hash';
export const SIGNER_SINGLE_ROLE_UNIQUE =
  'UQ_council_session_signers_single_role';

/**
 * Firmante del acta de una sesión: rol de esa sesión, respuesta y evidencia
 * de la firma electrónica (fecha, IP, navegador y huella del acta mostrada).
 * Nombre y correo se copian al pedir la firma; la imagen de la firma se copia
 * al firmar, para que cambiarla después no altere el acta.
 */
@Entity('council_session_signers')
@Index(SIGNER_MEMBER_UNIQUE, ['sessionId', 'councilMemberId'], {
  unique: true,
})
@Index(SIGNER_TOKEN_UNIQUE, ['tokenHash'], {
  unique: true,
  where: `"token_hash" IS NOT NULL`,
})
@Index(SIGNER_SINGLE_ROLE_UNIQUE, ['sessionId', 'sessionRole'], {
  unique: true,
  where: `"session_role" IN ('PRESIDENTE', 'SECRETARIO')`,
})
export class CouncilSessionSigner extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'session_id', type: 'uuid' })
  sessionId: string;

  @ManyToOne(() => CouncilSession, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'session_id',
    foreignKeyConstraintName: 'FK_council_session_signers_session',
  })
  session?: CouncilSession;

  @Column({ name: 'council_member_id', type: 'uuid' })
  councilMemberId: string;

  @ManyToOne(() => CouncilMember, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'council_member_id',
    foreignKeyConstraintName: 'FK_council_session_signers_council_member',
  })
  councilMember?: CouncilMember;

  @Column({ name: 'membership_id', type: 'uuid', nullable: true })
  membershipId: string | null;

  @ManyToOne(() => Membership, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'membership_id',
    foreignKeyConstraintName: 'FK_council_session_signers_membership',
  })
  membership?: Membership | null;

  @Column({ name: 'member_name', type: 'varchar', length: SIGNER_LIMITS.name })
  memberName: string;

  @Column({
    name: 'member_email',
    type: 'varchar',
    length: SIGNER_LIMITS.email,
  })
  memberEmail: string;

  @Column({
    name: 'session_role',
    type: 'enum',
    enum: SessionRole,
    enumName: 'council_session_signer_role',
  })
  sessionRole: SessionRole;

  @Column({
    type: 'enum',
    enum: SignerAnswer,
    enumName: 'council_session_signer_answer',
    default: SignerAnswer.Pending,
  })
  answer: SignerAnswer;

  @Column({ type: 'varchar', length: SIGNER_LIMITS.comment, nullable: true })
  comment: string | null;

  @Column({ name: 'answered_at', type: 'timestamptz', nullable: true })
  answeredAt: Date | null;

  @Column({
    name: 'ip_address',
    type: 'varchar',
    length: SIGNER_LIMITS.ipAddress,
    nullable: true,
  })
  ipAddress: string | null;

  @Column({
    name: 'user_agent',
    type: 'varchar',
    length: SIGNER_LIMITS.userAgent,
    nullable: true,
  })
  userAgent: string | null;

  /** SHA-256 del acta que la persona tuvo a la vista al responder. */
  @Column({
    name: 'minutes_sha256',
    type: 'varchar',
    length: 64,
    nullable: true,
  })
  minutesSha256: string | null;

  /** Copia de la imagen de la firma (solo si firmó y la tenía registrada). */
  @Column({
    name: 'signature_image_key',
    type: 'varchar',
    length: SIGNER_LIMITS.imageKey,
    nullable: true,
  })
  signatureImageKey: string | null;

  /** Usuario que respondió (por el enlace, su dueño). */
  @Column({ name: 'answered_by_user_id', type: 'uuid', nullable: true })
  answeredByUserId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'answered_by_user_id',
    foreignKeyConstraintName: 'FK_council_session_signers_answered_by',
  })
  answeredBy?: User | null;

  /** SHA-256 del enlace vigente. Se conserva al responder: la respuesta es la que vuelve el enlace de un solo uso. */
  @Column({ name: 'token_hash', type: 'varchar', length: 64, nullable: true })
  tokenHash: string | null;

  @Column({ name: 'token_expires_at', type: 'timestamptz', nullable: true })
  tokenExpiresAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
