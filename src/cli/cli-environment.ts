import { existsSync } from 'node:fs';
import { resolveEnvFilePath } from '../shared/config/environment';

/** Carga `.env.<NODE_ENV>` si existe; las variables ya definidas prevalecen. */
export function loadCliEnvironment(): void {
  const envFile = resolveEnvFilePath(process.env.NODE_ENV);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}
