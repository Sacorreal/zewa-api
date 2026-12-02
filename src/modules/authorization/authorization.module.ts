import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EffectiveAuthorizationService } from './effective-authorization.service';
import { Capability } from './entities/capability.entity';
import { RoleCapability } from './entities/role-capability.entity';
import { Role } from './entities/role.entity';

/** Catálogo de roles y capacidades, y resolución de los permisos efectivos. */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([Role, Capability, RoleCapability])],
  providers: [EffectiveAuthorizationService],
  exports: [EffectiveAuthorizationService, TypeOrmModule],
})
export class AuthorizationModule {}
