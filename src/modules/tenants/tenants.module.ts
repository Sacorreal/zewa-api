import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { TenantDocument } from './entities/tenant-document.entity';
import { TenantDocumentsService } from './tenant-documents.service';
import { TenantLogoStorage } from './tenant-logo';
import { TenantProfileService } from './tenant-profile.service';

/** Piezas compartidas sobre el conjunto (logo, documentos y edición de sus datos). */
@Module({
  imports: [TypeOrmModule.forFeature([TenantDocument]), AuditModule],
  providers: [TenantLogoStorage, TenantProfileService, TenantDocumentsService],
  exports: [TenantLogoStorage, TenantProfileService, TenantDocumentsService],
})
export class TenantsModule {}
