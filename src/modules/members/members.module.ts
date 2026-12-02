import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { ProxyAuthorizationsModule } from '../proxy-authorizations/proxy-authorizations.module';
import { RoleAssignmentsModule } from '../role-assignments/role-assignments.module';
import { Membership } from '../users/entities/membership.entity';
import { UsersModule } from '../users/users.module';
import { RoleAssignmentContract } from './entities/role-assignment-contract.entity';
import { MembersQueryService } from './members-query.service';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { RoleAssignmentsController } from './role-assignments.controller';

/** «Roles y responsabilidades» del conjunto: personas, roles y vinculación. */
@Module({
  imports: [
    TypeOrmModule.forFeature([Membership, RoleAssignmentContract]),
    UsersModule,
    RoleAssignmentsModule,
    ProxyAuthorizationsModule,
    AuditModule,
  ],
  controllers: [MembersController, RoleAssignmentsController],
  providers: [MembersService, MembersQueryService],
})
export class MembersModule {}
