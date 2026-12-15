import type { ConnectionOptions as TlsOptions, PeerCertificate } from 'tls';
import type { EnvReader } from '../env-reader';
import { buildDatabaseOptions } from './database-options.factory';

const readerFrom =
  (env: Record<string, string>): EnvReader =>
  (key) =>
    env[key];

const LOCAL_ENV = {
  NODE_ENV: 'local',
  DB_HOST: 'localhost',
  DB_USERNAME: 'postgres',
  DB_PASSWORD: 'secret',
  DB_NAME: 'zewa',
};

describe('buildDatabaseOptions', () => {
  it('usa host/puerto sin SSL ni migraciones automáticas en local', () => {
    const options = buildDatabaseOptions(readerFrom(LOCAL_ENV));

    expect(options).toMatchObject({
      type: 'postgres',
      host: 'localhost',
      port: 5432,
      username: 'postgres',
      database: 'zewa',
      synchronize: false,
      migrationsTableName: 'typeorm_migrations',
    });
    expect(options.ssl).toBeUndefined();
    expect(options.migrationsRun).toBeUndefined();
  });

  it('mantiene una conexión viva para no depender del DNS en cada petición', () => {
    const options = buildDatabaseOptions(readerFrom(LOCAL_ENV));
    expect(options.extra).toMatchObject({ min: 1, keepAlive: true });
  });

  it('respeta DB_PORT cuando se define', () => {
    const options = buildDatabaseOptions(
      readerFrom({ ...LOCAL_ENV, DB_PORT: '5433' }),
    );

    expect(options.port).toBe(5433);
  });

  it('usa DATABASE_URL con SSL y la CA en local, sin migraciones automáticas', () => {
    const url = 'postgresql://user:pass@postgres.internal:5432/railway';
    const options = buildDatabaseOptions(
      readerFrom({
        ...LOCAL_ENV,
        DATABASE_URL: url,
        DB_SSL_CA:
          '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
      }),
    );

    expect(options).toMatchObject({
      url,
      ssl: {
        ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
        rejectUnauthorized: true,
      },
    });
    expect(options.host).toBeUndefined();
    expect(options.migrationsRun).toBeUndefined();
  });

  it.each(['develop', 'production'])(
    'usa DATABASE_URL con SSL y migraciones automáticas en %s',
    (nodeEnv) => {
      const url = 'postgresql://user:pass@host:5432/zewa';
      const options = buildDatabaseOptions(
        readerFrom({ NODE_ENV: nodeEnv, DATABASE_URL: url }),
      );

      expect(options).toMatchObject({
        url,
        ssl: { rejectUnauthorized: true },
        migrationsRun: true,
        synchronize: false,
      });
      expect(options.host).toBeUndefined();
    },
  );

  it('permite CA propia y desactivar la verificación TLS de forma explícita', () => {
    const options = buildDatabaseOptions(
      readerFrom({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@host:5432/zewa',
        DB_SSL_CA: 'PEM',
        DB_SSL_REJECT_UNAUTHORIZED: 'false',
      }),
    );

    expect(options.ssl).toEqual({ ca: 'PEM', rejectUnauthorized: false });
  });

  it('verifica la identidad contra DB_SSL_CERT_HOSTNAME y no contra el host del proxy', () => {
    const options = buildDatabaseOptions(
      readerFrom({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@proxy.example.net:22452/zewa',
        DB_SSL_CERT_HOSTNAME: 'postgres.internal',
      }),
    );
    const check = (options.ssl as TlsOptions).checkServerIdentity!;
    const certFor = (name: string) =>
      ({
        subject: { CN: name },
        subjectaltname: `DNS:${name}`,
      }) as PeerCertificate;

    expect(
      check('proxy.example.net', certFor('postgres.internal')),
    ).toBeUndefined();
    expect(check('proxy.example.net', certFor('otro.host'))).toMatchObject({
      code: 'ERR_TLS_CERT_ALTNAME_INVALID',
    });
    expect(options.ssl).toMatchObject({ rejectUnauthorized: true });
  });

  it('no altera la verificación de identidad sin DB_SSL_CERT_HOSTNAME', () => {
    const options = buildDatabaseOptions(
      readerFrom({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@host:5432/zewa',
      }),
    );

    expect(options.ssl).not.toHaveProperty('checkServerIdentity');
  });

  it('convierte los \\n literales de DB_SSL_CA en saltos de línea', () => {
    const options = buildDatabaseOptions(
      readerFrom({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@host:5432/zewa',
        DB_SSL_CA:
          '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
      }),
    );

    expect(options.ssl).toMatchObject({
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
    });
  });

  it('usa host/puerto con migraciones automáticas en test sin DATABASE_URL', () => {
    const options = buildDatabaseOptions(
      readerFrom({ ...LOCAL_ENV, NODE_ENV: 'test', DB_NAME: 'zewa_test' }),
    );

    expect(options).toMatchObject({
      host: 'localhost',
      database: 'zewa_test',
      migrationsRun: true,
    });
    expect(options.url).toBeUndefined();
  });

  it('usa DATABASE_URL con SSL en test y fija la base de DB_NAME', () => {
    const options = buildDatabaseOptions(
      readerFrom({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://user:pass@postgres.internal:5432/railway',
        DB_NAME: 'zewa_test',
        DB_SSL_CA:
          '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
      }),
    );

    expect(options).toMatchObject({
      url: 'postgresql://user:pass@postgres.internal:5432/zewa_test',
      ssl: {
        ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
        rejectUnauthorized: true,
      },
      migrationsRun: true,
    });
    expect(options.host).toBeUndefined();
  });

  it('exige DB_NAME en test con DATABASE_URL para no truncar otra base', () => {
    expect(() =>
      buildDatabaseOptions(
        readerFrom({
          NODE_ENV: 'test',
          DATABASE_URL: 'postgresql://user:pass@host:5432/railway',
        }),
      ),
    ).toThrow('Falta la variable de entorno DB_NAME.');
  });

  it('falla con un NODE_ENV inválido', () => {
    expect(() =>
      buildDatabaseOptions(readerFrom({ NODE_ENV: 'staging' })),
    ).toThrow('NODE_ENV "staging" no es válido');
  });

  it('falla si falta una variable requerida', () => {
    expect(() =>
      buildDatabaseOptions(readerFrom({ NODE_ENV: 'develop' })),
    ).toThrow('Falta la variable de entorno DATABASE_URL.');
  });
});
