import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MembershipRole } from './entities/membership-role.entity';
import { Membership } from './entities/membership.entity';
import { User } from './entities/user.entity';
import { MemberEnrollment } from './member-enrollment';
import { MembershipsService } from './memberships.service';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, Membership, MembershipRole])],
  providers: [UsersService, MembershipsService, MemberEnrollment],
  exports: [UsersService, MembershipsService, MemberEnrollment],
})
export class UsersModule {}
