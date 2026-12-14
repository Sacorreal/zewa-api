import { Module, type Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SecurityModule } from '../../shared/security/security.module';
import { CapabilityGuard } from '../authorization/guards/capability.guard';
import { AuditModule } from '../audit/audit.module';
import { UsersModule } from '../users/users.module';
import { AuthSessionsService } from './auth-sessions.service';
import {
  AUTH_OPTIONS,
  type AuthOptions,
  buildAuthOptions,
} from './auth.config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { CredentialsVerifier } from './credentials-verifier';
import { PasswordChangeService } from './password-change.service';
import { AuthSession } from './entities/auth-session.entity';
import { AccessTokenGuard } from './guards/access-token.guard';
import { ScopeGuard } from './guards/scope.guard';
import { PasswordResetToken } from './password-reset/entities/password-reset-token.entity';
import {
  buildPasswordResetOptions,
  PASSWORD_RESET_OPTIONS,
  type PasswordResetOptions,
} from './password-reset/password-reset.config';
import { PasswordResetController } from './password-reset/password-reset.controller';
import { PasswordResetService } from './password-reset/password-reset.service';
import { TenantAccessService } from './tenant-access.service';
import { TenantLoginService } from './tenant-login.service';

const JWT_ALGORITHM = 'HS256';

const passwordResetOptionsProvider: Provider = {
  provide: PASSWORD_RESET_OPTIONS,
  inject: [ConfigService],
  useFactory: (config: ConfigService): PasswordResetOptions =>
    buildPasswordResetOptions((key) => config.get<unknown>(key)),
};

const authOptionsProvider: Provider = {
  provide: AUTH_OPTIONS,
  inject: [ConfigService],
  useFactory: (config: ConfigService): AuthOptions =>
    buildAuthOptions((key) => config.get<unknown>(key)),
};

/**
 * Autenticación global: registra `AccessTokenGuard`, `ScopeGuard` y
 * `CapabilityGuard` como guards de aplicación (en ese orden), así toda ruta
 * nueva nace protegida.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([AuthSession, PasswordResetToken]),
    UsersModule,
    AuditModule,
    SecurityModule,
    JwtModule.registerAsync({
      inject: [AUTH_OPTIONS],
      extraProviders: [authOptionsProvider],
      useFactory: (options: AuthOptions) => ({
        secret: options.accessTokenSecret,
        signOptions: {
          algorithm: JWT_ALGORITHM,
          expiresIn: options.accessTokenTtlSeconds,
        },
        verifyOptions: { algorithms: [JWT_ALGORITHM] },
      }),
    }),
  ],
  controllers: [AuthController, PasswordResetController],
  providers: [
    authOptionsProvider,
    AuthSessionsService,
    AuthService,
    CredentialsVerifier,
    PasswordChangeService,
    TenantAccessService,
    TenantLoginService,
    passwordResetOptionsProvider,
    PasswordResetService,
    { provide: APP_GUARD, useClass: AccessTokenGuard },
    { provide: APP_GUARD, useClass: ScopeGuard },
    { provide: APP_GUARD, useClass: CapabilityGuard },
  ],
})
export class AuthModule {}
