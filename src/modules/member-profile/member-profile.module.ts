import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { CouncilModule } from '../council/council.module';
import { MemberSignaturesModule } from '../member-signatures/member-signatures.module';
import { Membership } from '../users/entities/membership.entity';
import { MemberProfileController } from './member-profile.controller';
import { MemberProfileService } from './member-profile.service';

/** Perfil propio de cada persona del conjunto (datos del censo y teléfono). */
@Module({
  imports: [
    TypeOrmModule.forFeature([Membership]),
    AuditModule,
    CouncilModule,
    MemberSignaturesModule,
  ],
  controllers: [MemberProfileController],
  providers: [MemberProfileService],
})
export class MemberProfileModule {}
