import {
  lookup as dnsLookup,
  type LookupAddress,
  type LookupOptions,
} from 'dns';
import { Socket, type LookupFunction } from 'net';

type LookupResult = [address: string | LookupAddress[], family?: number];
type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  ...result: LookupResult | []
) => void;
export type Resolver = (
  hostname: string,
  options: LookupOptions,
  callback: LookupCallback,
) => void;

export interface ResilientLookupOptions {
  retries: number;
  retryDelayMs: number;
  resolve?: Resolver;
}

/** Fallos del resolvedor que suelen ser momentáneos (red o DNS del router). */
const TRANSIENT_DNS_ERRORS = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'EAI_FAIL',
  'ETIMEOUT',
]);

const isTransient = (error: NodeJS.ErrnoException): boolean =>
  TRANSIENT_DNS_ERRORS.has(error.code ?? '');

const cacheKey = (hostname: string, options: LookupOptions): string =>
  `${hostname}|${options.all ? 'all' : (options.family ?? 0)}`;

/**
 * `dns.lookup` con reintentos ante fallos momentáneos y, si se agotan, la
 * última resolución exitosa del mismo host: un parpadeo del DNS no tumba la
 * conexión a un host que ya se resolvió.
 */
export function resilientLookup({
  retries,
  retryDelayMs,
  resolve = dnsLookup,
}: ResilientLookupOptions): LookupFunction {
  const lastKnown = new Map<string, LookupResult>();

  return ((hostname, options, callback: LookupCallback) => {
    const key = cacheKey(hostname, options);
    const attempt = (remaining: number): void =>
      resolve(hostname, options, (error, ...result) => {
        if (!error) {
          lastKnown.set(key, result as LookupResult);
          return callback(null, ...result);
        }
        if (!isTransient(error)) return callback(error, ...result);
        if (remaining > 0) {
          setTimeout(() => attempt(remaining - 1), retryDelayMs);
          return;
        }
        const known = lastKnown.get(key);
        return known ? callback(null, ...known) : callback(error, ...result);
      });

    attempt(retries);
  }) as LookupFunction;
}

/**
 * Fábrica de sockets para la opción `stream` de `pg`, que conecta con
 * `connect(port, host)` y no permite indicar el `lookup`. Las conexiones por
 * socket de Unix (un solo argumento) siguen igual.
 */
export const socketWithLookup = (lookup: LookupFunction) => (): Socket => {
  const socket = new Socket();
  const connect = socket.connect.bind(socket) as (...args: unknown[]) => Socket;
  socket.connect = (...args: unknown[]) => {
    const [port, host] = args;
    return typeof port === 'number' && typeof host === 'string'
      ? connect({ port, host, lookup })
      : connect(...args);
  };
  return socket;
};
