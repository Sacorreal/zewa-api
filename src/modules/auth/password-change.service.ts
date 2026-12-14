import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { RequestMeta } from '../../shared/http/request-meta.decorator';
import { PasswordHasher } from '../../shared/security/password-hasher';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import { AuditService } from '../audit/audit.service';
import { UsersService } from '../users/users.service';
import { revokeOtherUserSessions } from './auth-sessions.service';
import type { AuthPrincipal } from './auth.types';
import { CredentialsVerifier } from './credentials-verifier';

/** 400 y no 401: una contraseña actual errada no debe cerrar la sesión en el frontend. */
const WRONG_CURRENT_PASSWORD = 'La contraseña actual no es correcta.';
const SAME_PASSWORD = 'La contraseña nueva debe ser distinta de la actual.';

/**
 * Cambio de contraseña con la sesión iniciada (cuentas de conjunto). Exige la
 * actual con las mismas reglas de bloqueo del login y cierra las demás
 * sesiones; la del dispositivo actual sigue abierta.
 */
@Injectable()
export class PasswordChangeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly users: UsersService,
    private readonly credentials: CredentialsVerifier,
    private readonly passwordHasher: PasswordHasher,
    private readonly audit: AuditService,
  ) {}

  async change(
    principal: AuthPrincipal,
    currentPassword: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<void> {
    const user = await this.users.findById(principal.userId);
    const verified = await this.credentials.verify(user, currentPassword);
    if (!verified) throw new BadRequestException(WRONG_CURRENT_PASSWORD);
    if (currentPassword === newPassword) {
      throw new BadRequestException(SAME_PASSWORD);
    }

    const passwordHash = await this.passwordHasher.hash(newPassword);
    await this.dataSource.transaction(async (manager) => {
      await this.users.changePassword(verified.id, passwordHash, manager);
      await revokeOtherUserSessions(manager, verified.id, principal.familyId);
      await this.audit.record(
        {
          actorUserId: verified.id,
          tenantId: principal.tenantId,
          action: AuditAction.PasswordChanged,
          entityType: AuditEntityType.User,
          entityId: verified.id,
          newValues: { otherSessionsRevoked: true },
          meta,
        },
        manager,
      );
    });
  }
}
