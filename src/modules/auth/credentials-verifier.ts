import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { PasswordHasher } from '../../shared/security/password-hasher';
import { type User, UserStatus } from '../users/entities/user.entity';
import { UsersService } from '../users/users.service';
import { AUTH_OPTIONS, type AuthOptions } from './auth.config';

const LOCKED_MESSAGE =
  'Demasiados intentos fallidos. Intenta de nuevo más tarde.';

/**
 * Verificación de contraseña común a todos los accesos: bloqueo temporal,
 * conteo de intentos fallidos y tiempo de respuesta constante aunque la
 * cuenta no exista. Cada acceso decide el mensaje de error y la auditoría.
 */
@Injectable()
export class CredentialsVerifier {
  constructor(
    private readonly users: UsersService,
    private readonly passwordHasher: PasswordHasher,
    @Inject(AUTH_OPTIONS) private readonly options: AuthOptions,
  ) {}

  /** Usuario verificado, o `null` si la cuenta no existe o no coincide. */
  verify(user: User | null, password: string): Promise<User | null> {
    return this.verifyAny(user ? [user] : [], password);
  }

  /**
   * Devuelve el primer candidato cuya contraseña coincide. Si no hay
   * coincidencia, el intento fallido se cuenta en todos los candidatos
   * evaluados. Responde 429 si todos están bloqueados.
   */
  async verifyAny(
    candidates: readonly User[],
    password: string,
  ): Promise<User | null> {
    if (candidates.length === 0) {
      await this.passwordHasher.verify(password, undefined);
      return null;
    }

    const unlocked = candidates.filter((user) => !this.isLocked(user));
    if (unlocked.length === 0) {
      throw new HttpException(LOCKED_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    }

    for (const user of unlocked) {
      if (await this.matches(user, password)) {
        await this.users.resetFailedLogins(user);
        return user;
      }
    }

    await Promise.all(unlocked.map((user) => this.registerFailure(user)));
    return null;
  }

  private async matches(user: User, password: string): Promise<boolean> {
    const passwordMatches = await this.passwordHasher.verify(
      password,
      user.passwordHash,
    );
    return passwordMatches && user.status === UserStatus.Active;
  }

  private isLocked(user: User): boolean {
    return user.lockedUntil !== null && user.lockedUntil > new Date();
  }

  private registerFailure(user: User): Promise<void> {
    return this.users.registerFailedLogin(
      user,
      this.options.maxFailedLogins,
      this.options.lockoutMinutes,
    );
  }
}
