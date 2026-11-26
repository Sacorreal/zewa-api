import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { TenantLogoStorage } from './tenant-logo';
import { TenantProfileService } from './tenant-profile.service';

/** Piezas compartidas sobre el conjunto (logo y edición de sus datos). */
@Module({
  imports: [AuditModule],
  providers: [TenantLogoStorage, TenantProfileService],
  exports: [TenantLogoStorage, TenantProfileService],
})
export class TenantsModule {}
