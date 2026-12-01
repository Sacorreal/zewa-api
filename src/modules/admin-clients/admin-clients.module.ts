import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { InvitationsModule } from '../invitations/invitations.module';
import { PropertiesModule } from '../properties/properties.module';
import { Tenant } from '../tenants/entities/tenant.entity';
import { TenantsModule } from '../tenants/tenants.module';
import { User } from '../users/entities/user.entity';
import { UsersModule } from '../users/users.module';
import { AdminClientsQueryService } from './admin-clients-query.service';
import { AdminClientsController } from './admin-clients.controller';
import { AdminClientsService } from './admin-clients.service';

/** Administración global de clientes (conjuntos residenciales). */
@Module({
  imports: [
    TypeOrmModule.forFeature([Tenant, User]),
    UsersModule,
    InvitationsModule,
    AuditModule,
    TenantsModule,
    PropertiesModule,
  ],
  controllers: [AdminClientsController],
  providers: [AdminClientsService, AdminClientsQueryService],
})
export class AdminClientsModule {}
