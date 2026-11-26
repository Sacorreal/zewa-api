import { HttpException, HttpStatus } from '@nestjs/common';
import type { PasswordHasher } from '../../shared/security/password-hasher';
import { type User, UserStatus } from '../users/entities/user.entity';
import type { UsersService } from '../users/users.service';
import type { AuthOptions } from './auth.config';
import { CredentialsVerifier } from './credentials-verifier';

const OPTIONS = { maxFailedLogins: 5, lockoutMinutes: 15 } as AuthOptions;

const userWith = (overrides: Partial<User>): User =>
  ({
    id: 'user-1',
    passwordHash: '$argon2id$hash',
    status: UserStatus.Active,
    failedLoginAttempts: 0,
    lockedUntil: null,
    ...overrides,
  }) as User;

describe('CredentialsVerifier', () => {
  const users = {
    registerFailedLogin: jest.fn(),
    resetFailedLogins: jest.fn(),
  };
  const hasher = { verify: jest.fn() };
  const verifier = new CredentialsVerifier(
    users as unknown as UsersService,
    hasher as unknown as PasswordHasher,
    OPTIONS,
  );

  beforeEach(() => jest.resetAllMocks());

  it('sin candidatos verifica contra el hash ficticio y devuelve null', async () => {
    await expect(verifier.verifyAny([], 'x')).resolves.toBeNull();
    expect(hasher.verify).toHaveBeenCalledWith('x', undefined);
  });

  it('devuelve el candidato que coincide y reinicia sus intentos', async () => {
    const a = userWith({ id: 'a' });
    const b = userWith({ id: 'b' });
    hasher.verify.mockResolvedValueOnce(false).mockResolvedValueOnce(true);

    await expect(verifier.verifyAny([a, b], 'clave')).resolves.toBe(b);
    expect(users.resetFailedLogins).toHaveBeenCalledWith(b);
    expect(users.registerFailedLogin).not.toHaveBeenCalled();
  });

  it('sin coincidencia cuenta el intento fallido en cada candidato', async () => {
    const a = userWith({ id: 'a' });
    const b = userWith({ id: 'b' });
    hasher.verify.mockResolvedValue(false);

    await expect(verifier.verifyAny([a, b], 'mala')).resolves.toBeNull();
    expect(users.registerFailedLogin).toHaveBeenCalledWith(a, 5, 15);
    expect(users.registerFailedLogin).toHaveBeenCalledWith(b, 5, 15);
  });

  it('una cuenta no activa no inicia sesión aunque la contraseña coincida', async () => {
    hasher.verify.mockResolvedValue(true);
    await expect(
      verifier.verify(userWith({ status: UserStatus.Disabled }), 'clave'),
    ).resolves.toBeNull();
  });

  it('si todos los candidatos están bloqueados responde 429 sin verificar', async () => {
    const locked = userWith({ lockedUntil: new Date(Date.now() + 60_000) });

    const error = await verifier
      .verify(locked, 'clave')
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(
      HttpStatus.TOO_MANY_REQUESTS,
    );
    expect(hasher.verify).not.toHaveBeenCalled();
  });
});
