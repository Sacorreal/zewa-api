import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  type TenantEmailBrand,
  TenantEmailBrandSource,
} from '../../shared/notifications';
import { Tenant } from './entities/tenant.entity';
import { TenantLogoStorage } from './tenant-logo';

/**
 * Identidad con la que un conjunto firma los correos a sus miembros: nombre,
 * logo público (estable, sirve en correos antiguos) y correo de contacto.
 */
@Injectable()
export class TenantEmailBrandResolver extends TenantEmailBrandSource {
  constructor(
    @InjectRepository(Tenant) private readonly tenants: Repository<Tenant>,
    private readonly logos: TenantLogoStorage,
  ) {
    super();
  }

  async brandOf(tenantId: string): Promise<TenantEmailBrand> {
    const tenant = await this.tenants.findOneByOrFail({ id: tenantId });
    return {
      name: tenant.name,
      logoUrl: await this.logos.urlFor(tenant.id, tenant.logoKey),
      replyTo: tenant.contactEmail,
    };
  }
}
