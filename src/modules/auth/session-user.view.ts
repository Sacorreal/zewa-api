import type { PlatformRole, User } from '../users/entities/user.entity';
import type { IssuedTokens } from './auth.types';

export interface SessionUserView {
  id: string;
  email: string;
  platformRole: PlatformRole | null;
}

export interface LoginResult {
  tokens: IssuedTokens;
  user: SessionUserView;
}

export function toSessionUserView(user: User): SessionUserView {
  return { id: user.id, email: user.email, platformRole: user.platformRole };
}
