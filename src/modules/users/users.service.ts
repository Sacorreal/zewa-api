import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import { normalizeEmail } from '../../utils/email';
import { chunked } from '../../utils/chunked';
import { User, UserStatus } from './entities/user.entity';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.users.findOneBy({ email: normalizeEmail(email) });
  }

  findById(id: string): Promise<User | null> {
    return this.users.findOneBy({ id });
  }

  /**
   * Reutiliza la identidad si el correo ya existe (una persona puede
   * administrar varios conjuntos); si no, la crea pendiente y sin contraseña.
   * `orIgnore` + relectura evita duplicados ante solicitudes concurrentes.
   */
  async findOrCreatePending(
    email: string,
    manager: EntityManager,
  ): Promise<User> {
    const normalized = normalizeEmail(email);
    const repository = manager.getRepository(User);

    await repository
      .createQueryBuilder()
      .insert()
      .values({ email: normalized, status: UserStatus.PendingActivation })
      .orIgnore()
      .execute();

    return repository.findOneByOrFail({ email: normalized });
  }

  /**
   * Versión masiva de `findOrCreatePending` (cargas del censo): devuelve los
   * usuarios indexados por correo normalizado.
   */
  async findOrCreatePendingMany(
    emails: readonly string[],
    manager: EntityManager,
  ): Promise<Map<string, User>> {
    const normalized = [...new Set(emails.map(normalizeEmail))];
    const repository = manager.getRepository(User);
    for (const chunk of chunked(normalized)) {
      await repository
        .createQueryBuilder()
        .insert()
        .values(
          chunk.map((email) => ({
            email,
            status: UserStatus.PendingActivation,
          })),
        )
        .orIgnore()
        .execute();
    }
    const users = await repository.findBy({ email: In(normalized) });
    return new Map(users.map((user) => [user.email, user]));
  }

  /** Correos (normalizados) de la lista que pertenecen a usuarios de plataforma. */
  async findPlatformUserEmails(
    emails: readonly string[],
  ): Promise<Set<string>> {
    const users = await this.users.findBy({
      email: In([...new Set(emails.map(normalizeEmail))]),
      platformRole: Not(IsNull()),
    });
    return new Set(users.map(({ email }) => email));
  }

  async registerFailedLogin(
    user: User,
    maxAttempts: number,
    lockoutMinutes: number,
  ): Promise<void> {
    const attempts = user.failedLoginAttempts + 1;
    const locked = attempts >= maxAttempts;
    await this.users.update(user.id, {
      failedLoginAttempts: locked ? 0 : attempts,
      lockedUntil: locked
        ? new Date(Date.now() + lockoutMinutes * 60_000)
        : user.lockedUntil,
    });
  }

  /** Reemplaza la contraseña y desbloquea la cuenta (recuperación o restablecimiento). */
  async changePassword(
    userId: string,
    passwordHash: string,
    manager: EntityManager,
  ): Promise<void> {
    await manager.getRepository(User).update(userId, {
      passwordHash,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
  }

  async resetFailedLogins(user: User): Promise<void> {
    if (user.failedLoginAttempts === 0 && user.lockedUntil === null) return;
    await this.users.update(user.id, {
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
  }
}
