import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { ContextDocumentEntity } from '../../context-documents/context-document.entity';
import { Tenant } from './tenant.entity';

/**
 * Documento de referencia del conjunto (reglamento, manual de convivencia,
 * actas...) que sirve de contexto para el agente de IA.
 *
 * Hereda las columnas comunes de `ContextDocumentEntity`, por lo que declara
 * aquí el `tenant_id` con la misma forma que `TenantScopedEntity`: siempre
 * resuelto en el backend y listo para Row Level Security.
 */
@Entity('tenant_documents')
export class TenantDocument extends ContextDocumentEntity {
  @Index()
  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'tenant_id' })
  tenant?: Tenant;
}
