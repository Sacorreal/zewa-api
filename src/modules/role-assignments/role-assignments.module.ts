import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { RoleAssignments } from './role-assignments';

/** Escritura auditada de las asignaciones de roles, compartida por los módulos que las otorgan. */
@Module({
  imports: [AuditModule],
  providers: [RoleAssignments],
  exports: [RoleAssignments],
})
export class RoleAssignmentsModule {}
