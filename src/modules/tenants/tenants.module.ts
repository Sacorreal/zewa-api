import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { TenantDocument } from './entities/tenant-document.entity';
import { Tenant } from './entities/tenant.entity';
import { TenantEmailBrandResolver } from './tenant-email-brand';
import { TenantDocumentsService } from './tenant-documents.service';
import { TenantLogoStorage } from './tenant-logo';
import { TenantProfileService } from './tenant-profile.service';

/** Piezas compartidas sobre el conjunto (logo, documentos, edición de sus datos e identidad en los correos). */
@Module({
  imports: [TypeOrmModule.forFeature([Tenant, TenantDocument]), AuditModule],
  providers: [
    TenantLogoStorage,
    TenantProfileService,
    TenantDocumentsService,
    TenantEmailBrandResolver,
  ],
  exports: [
    TenantLogoStorage,
    TenantProfileService,
    TenantDocumentsService,
    TenantEmailBrandResolver,
  ],
})
export class TenantsModule {}
