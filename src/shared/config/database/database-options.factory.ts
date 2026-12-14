import { join } from 'path';
import type { PostgresDataSourceOptions } from 'typeorm/driver/postgres/PostgresDataSourceOptions';
import { EnvReader, readOptional, readRequired } from '../env-reader';
import { NodeEnv, isNodeEnv } from '../environment';

type ConnectionOptions = Pick<
  PostgresDataSourceOptions,
  | 'host'
  | 'port'
  | 'username'
  | 'password'
  | 'database'
  | 'url'
  | 'ssl'
  | 'migrationsRun'
>;

const DEFAULT_DB_PORT = 5432;

/**
 * Cada conexión nueva resuelve el host por DNS. Con los valores por defecto de
 * `pg` (cierra las ociosas a los 10 s) casi toda petición tras una pausa abre
 * una conexión y depende de esa resolución; un fallo transitorio (ENOTFOUND)
 * tumbaba la petición. Se conserva una conexión viva con keepalive TCP.
 */
const POOL_OPTIONS = {
  min: 1,
  idleTimeoutMillis: 5 * 60_000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 30_000,
  connectionTimeoutMillis: 10_000,
};
const MIGRATIONS_GLOB = join(__dirname, '../../../migrations/*.{ts,js}');

const localConnection = (read: EnvReader): ConnectionOptions => ({
  host: readRequired(read, 'DB_HOST'),
  port: Number(readOptional(read, 'DB_PORT') ?? DEFAULT_DB_PORT),
  username: readRequired(read, 'DB_USERNAME'),
  password: readRequired(read, 'DB_PASSWORD'),
  database: readRequired(read, 'DB_NAME'),
});

/**
 * Los paneles de variables (p. ej. Railway) guardan el PEM en una línea con
 * `\n` literales, que Node no acepta como certificado.
 */
const readCertificate = (read: EnvReader, key: string): string | undefined =>
  readOptional(read, key)?.replace(/\\n/g, '\n');

const sslOptions = (read: EnvReader): ConnectionOptions['ssl'] => ({
  ca: readCertificate(read, 'DB_SSL_CA'),
  rejectUnauthorized:
    readOptional(read, 'DB_SSL_REJECT_UNAUTHORIZED') !== 'false',
});

const remoteConnection = (read: EnvReader): ConnectionOptions => ({
  url: readRequired(read, 'DATABASE_URL'),
  ssl: sslOptions(read),
  migrationsRun: true,
});

/**
 * `pg` da prioridad a la base de la URL sobre la opción `database`, así que se
 * reescribe en la propia URL: las suites truncan la base y nunca deben tocar
 * otra distinta de DB_NAME, aunque la URL del proveedor apunte a la principal.
 */
export const withDatabaseName = (url: string, database: string): string => {
  const parsed = new URL(url);
  parsed.pathname = `/${encodeURIComponent(database)}`;
  return parsed.toString();
};

const remoteTestConnection = (read: EnvReader): ConnectionOptions => ({
  url: withDatabaseName(
    readRequired(read, 'DATABASE_URL'),
    readRequired(read, 'DB_NAME'),
  ),
  ssl: sslOptions(read),
});

/**
 * Base de datos efímera de integración/e2e: aplica las migraciones al arrancar.
 * Con DATABASE_URL usa la base remota (URL + SSL) con el nombre de DB_NAME; sin
 * ella, la conexión por host de local.
 */
const testConnection = (read: EnvReader): ConnectionOptions => ({
  ...(readOptional(read, 'DATABASE_URL')
    ? remoteTestConnection(read)
    : localConnection(read)),
  migrationsRun: true,
});

const CONNECTION_BY_ENV: Record<
  NodeEnv,
  (read: EnvReader) => ConnectionOptions
> = {
  [NodeEnv.Local]: localConnection,
  [NodeEnv.Develop]: remoteConnection,
  [NodeEnv.Production]: remoteConnection,
  [NodeEnv.Test]: testConnection,
};

export function buildDatabaseOptions(
  read: EnvReader,
): PostgresDataSourceOptions {
  const nodeEnv = read('NODE_ENV');
  if (!isNodeEnv(nodeEnv)) {
    throw new Error(
      `NODE_ENV "${String(nodeEnv)}" no es válido para la configuración de base de datos.`,
    );
  }

  return {
    type: 'postgres',
    synchronize: false,
    migrations: [MIGRATIONS_GLOB],
    migrationsTableName: 'typeorm_migrations',
    // gen_random_uuid() es nativo desde PostgreSQL 13: no requiere extensiones.
    uuidExtension: 'pgcrypto',
    installExtensions: false,
    // Las consultas y sus parámetros incluyen hashes, tokens y datos personales.
    logging: false,
    extra: POOL_OPTIONS,
    ...CONNECTION_BY_ENV[nodeEnv](read),
  };
}
