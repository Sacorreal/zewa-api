import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClientLogoStorage } from '../admin-clients/client-logo';
import { Tenant } from '../tenants/entities/tenant.entity';
import { TenantWorkspaceController } from './tenant-workspace.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Tenant])],
  controllers: [TenantWorkspaceController],
  providers: [ClientLogoStorage],
})
export class TenantWorkspaceModule {}
