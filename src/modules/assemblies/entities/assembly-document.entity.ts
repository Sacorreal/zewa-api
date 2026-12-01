import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { AssemblyUpload } from './assembly-upload.entity';
import { Assembly } from './assembly.entity';

/** Los poderes no son un tipo de documento: son `AssemblyProxy`, uno por inmueble. */
export enum AssemblyDocumentType {
  Convocation = 'CONVOCATION',
  Attendance = 'ATTENDANCE',
  Minutes = 'MINUTES',
  AuditReport = 'AUDIT_REPORT',
  Recording = 'RECORDING',
  Annex = 'ANNEX',
  /** Generado al cerrar: une en un PDF los poderes registrados. */
  ProxiesMerged = 'PROXIES_MERGED',
}

export const ASSEMBLY_DOCUMENT_NAME_MAX_LENGTH = 150;

/** Documento del expediente de una asamblea; el binario vive privado en el storage. */
@Entity('assembly_documents')
@Index('IDX_assembly_documents_assembly', ['assemblyId'])
export class AssemblyDocument extends AssemblyUpload {
  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_assembly_documents_tenant',
  })
  tenant?: Tenant;

  @ManyToOne(() => Assembly, (assembly) => assembly.documents, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'assembly_id',
    foreignKeyConstraintName: 'FK_assembly_documents_assembly',
  })
  assembly?: Assembly;

  @Column({
    type: 'enum',
    enum: AssemblyDocumentType,
    enumName: 'assembly_document_type',
  })
  type: AssemblyDocumentType;

  /** Nombre del anexo o la etiqueta del tipo. */
  @Column({ type: 'varchar', length: ASSEMBLY_DOCUMENT_NAME_MAX_LENGTH })
  name: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'uploaded_by',
    foreignKeyConstraintName: 'FK_assembly_documents_uploaded_by',
  })
  uploadedBy?: User;
}
