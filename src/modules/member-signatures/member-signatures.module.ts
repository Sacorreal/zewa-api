import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { MemberSignature } from './entities/member-signature.entity';
import { MemberSignaturesController } from './member-signatures.controller';
import { MemberSignatures } from './member-signatures.service';

/** Firma PNG de cada persona del conjunto, reutilizable por los documentos que se firman. */
@Module({
  imports: [TypeOrmModule.forFeature([MemberSignature]), AuditModule],
  controllers: [MemberSignaturesController],
  providers: [MemberSignatures],
  exports: [MemberSignatures],
})
export class MemberSignaturesModule {}
