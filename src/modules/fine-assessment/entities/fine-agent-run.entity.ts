import { Column, CreateDateColumn, PrimaryGeneratedColumn } from 'typeorm';
import { TenantScopedEntity } from '../../../shared/tenancy/tenant-scoped.entity';
import { AgentRunStatus } from '../../ai-context/agent-kit/agent-run';
import type { LabeledSource } from '../../ai-context/agent-kit/labeled-sources';

/**
 * Columnas comunes de una ejecución del agente tasador: `RUNNING` mientras
 * trabaja y, al terminar, inmutable (lo garantiza un trigger).
 */
export abstract class FineAgentRun extends TenantScopedEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: AgentRunStatus,
    enumName: 'fine_agent_run_status',
    default: AgentRunStatus.Running,
  })
  status: AgentRunStatus;

  /** Documentos consultados (o no legibles), con la etiqueta que vio el modelo. */
  @Column({ type: 'jsonb', nullable: true })
  sources: LabeledSource[] | null;

  @Column({ type: 'varchar', length: 32, nullable: true })
  provider: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  model: string | null;

  @Column({ name: 'input_tokens', type: 'integer', nullable: true })
  inputTokens: number | null;

  @Column({ name: 'output_tokens', type: 'integer', nullable: true })
  outputTokens: number | null;

  @Column({ name: 'failure_reason', type: 'text', nullable: true })
  failureReason: string | null;

  @Column({ name: 'requested_by', type: 'uuid' })
  requestedById: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;
}
