import type { LookupOptions } from 'dns';
import { type Resolver, resilientLookup } from './resilient-lookup';

const dnsError = (code: string): NodeJS.ErrnoException =>
  Object.assign(new Error(code), { code });

type Outcome = NodeJS.ErrnoException | string;

const scriptedResolver = (outcomes: Outcome[]) => {
  const calls: string[] = [];
  const resolve: Resolver = (hostname, _options, callback) => {
    calls.push(hostname);
    const next = outcomes.shift() ?? 'sin guion';
    if (typeof next === 'string') callback(null, next, 4);
    else callback(next);
  };
  return { resolve, calls };
};

const lookupOnce = (
  lookup: ReturnType<typeof resilientLookup>,
  options: LookupOptions = {},
) =>
  new Promise<{ error: NodeJS.ErrnoException | null; address?: unknown }>(
    (done) =>
      lookup('db.example.net', options, (error, address) =>
        done({ error, address }),
      ),
  );

describe('resilientLookup', () => {
  it('reintenta ante un fallo momentáneo del DNS', async () => {
    const { resolve, calls } = scriptedResolver([
      dnsError('ENOTFOUND'),
      dnsError('EAI_AGAIN'),
      '10.0.0.1',
    ]);
    const lookup = resilientLookup({ retries: 3, retryDelayMs: 0, resolve });

    await expect(lookupOnce(lookup)).resolves.toEqual({
      error: null,
      address: '10.0.0.1',
    });
    expect(calls).toHaveLength(3);
  });

  it('usa la última dirección conocida si se agotan los reintentos', async () => {
    const { resolve } = scriptedResolver([
      '10.0.0.1',
      dnsError('ENOTFOUND'),
      dnsError('ENOTFOUND'),
    ]);
    const lookup = resilientLookup({ retries: 1, retryDelayMs: 0, resolve });

    await lookupOnce(lookup);

    await expect(lookupOnce(lookup)).resolves.toEqual({
      error: null,
      address: '10.0.0.1',
    });
  });

  it('propaga el error si nunca se resolvió el host', async () => {
    const { resolve } = scriptedResolver([
      dnsError('ENOTFOUND'),
      dnsError('ENOTFOUND'),
    ]);
    const lookup = resilientLookup({ retries: 1, retryDelayMs: 0, resolve });

    const { error } = await lookupOnce(lookup);

    expect(error?.code).toBe('ENOTFOUND');
  });

  it('no reintenta errores que no son momentáneos', async () => {
    const { resolve, calls } = scriptedResolver([dnsError('EINVAL')]);
    const lookup = resilientLookup({ retries: 3, retryDelayMs: 0, resolve });

    const { error } = await lookupOnce(lookup);

    expect(error?.code).toBe('EINVAL');
    expect(calls).toHaveLength(1);
  });
});
