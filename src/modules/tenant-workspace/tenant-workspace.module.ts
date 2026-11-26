import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Tenant } from '../tenants/entities/tenant.entity';
import { TenantsModule } from '../tenants/tenants.module';
import { TenantDocumentsController } from './tenant-documents.controller';
import { TenantWorkspaceController } from './tenant-workspace.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Tenant]), TenantsModule],
  controllers: [TenantWorkspaceController, TenantDocumentsController],
})
export class TenantWorkspaceModule {}
