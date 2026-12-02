import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { RoleAssignmentsModule } from '../role-assignments/role-assignments.module';
import { UsersModule } from '../users/users.module';
import { ProxyAuthorization } from './entities/proxy-authorization.entity';
import { ProxyAuthorizationPolicy } from './proxy-authorization.policy';
import { ProxyAuthorizationsQueryService } from './proxy-authorizations-query.service';
import { ProxyAuthorizationsController } from './proxy-authorizations.controller';
import { ProxyAuthorizationsService } from './proxy-authorizations.service';

/** Apoderados: autorizaciones de representación que respaldan el rol APODERADO. */
@Module({
  imports: [
    TypeOrmModule.forFeature([ProxyAuthorization]),
    UsersModule,
    RoleAssignmentsModule,
    AuditModule,
  ],
  controllers: [ProxyAuthorizationsController],
  providers: [
    ProxyAuthorizationsService,
    ProxyAuthorizationsQueryService,
    ProxyAuthorizationPolicy,
  ],
  exports: [ProxyAuthorizationsQueryService, ProxyAuthorizationPolicy],
})
export class ProxyAuthorizationsModule {}
