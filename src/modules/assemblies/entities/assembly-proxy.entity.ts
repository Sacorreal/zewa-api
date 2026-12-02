import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { Property } from '../../properties/entities/property.entity';
import { Tenant } from '../../tenants/entities/tenant.entity';
import { User } from '../../users/entities/user.entity';
import { AssemblyUpload } from './assembly-upload.entity';
import { Assembly } from './assembly.entity';

/** Un solo poder verificado por inmueble en cada asamblea. */
export const ASSEMBLY_PROXY_UNIQUE = 'UQ_assembly_proxies_property';

/**
 * Poder con el que se representó un inmueble (unidad de la estructura) en la
 * asamblea. Una vez verificado es de solo lectura: no se edita ni se elimina.
 */
@Entity('assembly_proxies')
@Index('IDX_assembly_proxies_assembly', ['assemblyId'])
@Index(ASSEMBLY_PROXY_UNIQUE, ['assemblyId', 'propertyId'], {
  unique: true,
  where: `"upload_status" = 'UPLOADED'`,
})
export class AssemblyProxy extends AssemblyUpload {
  @ManyToOne(() => Tenant, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'tenant_id',
    foreignKeyConstraintName: 'FK_assembly_proxies_tenant',
  })
  tenant?: Tenant;

  @ManyToOne(() => Assembly, (assembly) => assembly.proxies, {
    onDelete: 'RESTRICT',
  })
  @JoinColumn({
    name: 'assembly_id',
    foreignKeyConstraintName: 'FK_assembly_proxies_assembly',
  })
  assembly?: Assembly;

  @Column({ name: 'property_id', type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'property_id',
    foreignKeyConstraintName: 'FK_assembly_proxies_property',
  })
  property?: Property;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({
    name: 'uploaded_by',
    foreignKeyConstraintName: 'FK_assembly_proxies_uploaded_by',
  })
  uploadedBy?: User;
}
