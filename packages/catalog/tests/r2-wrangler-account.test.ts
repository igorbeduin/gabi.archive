import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteObject, putObject, resolveTarget } from '../scripts/lib/r2.ts';
import { CLOUDFLARE_ACCOUNT_ID } from '../src/cloudflare-account.ts';

/**
 * Sem token, os CLIs do catálogo gravam pelo `wrangler`. Com o login em mais de uma conta, o
 * wrangler recusa sem `CLOUDFLARE_ACCOUNT_ID` no ambiente (#884, o `db:push` da #881): a conta do
 * alvo tem de ir no `env` de cada processo, no PUT e no DELETE.
 */
const calls: { command: string; args: string[]; env?: NodeJS.ProcessEnv }[] = [];

vi.mock('node:child_process', () => ({
  spawn: (command: string, args: string[], options: { env?: NodeJS.ProcessEnv }) => {
    calls.push({ command, args, env: options.env });
    const proc = Object.assign(new EventEmitter(), { stderr: new EventEmitter() });
    queueMicrotask(() => proc.emit('close', 0));
    return proc;
  },
}));

describe('wrangler com a conta do alvo (#884)', () => {
  afterEach(() => {
    calls.length = 0;
    vi.unstubAllEnvs();
  });

  it('o PUT passa a conta do módulo quando o ambiente não tem nenhuma', async () => {
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', '');
    const target = resolveTarget();
    expect(target.token).toBeNull();

    await putObject(target, 'catalogs/site.json', new Uint8Array([123, 125]), 'application/json');

    expect(calls).toHaveLength(1);
    expect(calls[0].args.slice(0, 4)).toEqual(['wrangler', 'r2', 'object', 'put']);
    expect(calls[0].env?.CLOUDFLARE_ACCOUNT_ID).toBe(CLOUDFLARE_ACCOUNT_ID);
  });

  it('o DELETE passa a conta do ambiente quando ela existe, e o resto do ambiente segue junto', async () => {
    vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '0123456789abcdef0123456789abcdef');
    vi.stubEnv('CLOUDFLARE_API_TOKEN', '');
    vi.stubEnv('GABI_TESTE_884', 'segue');
    const target = resolveTarget();

    await deleteObject(target, 'archive/peca.jpg');

    expect(calls).toHaveLength(1);
    expect(calls[0].args.slice(0, 4)).toEqual(['wrangler', 'r2', 'object', 'delete']);
    expect(calls[0].env?.CLOUDFLARE_ACCOUNT_ID).toBe('0123456789abcdef0123456789abcdef');
    expect(calls[0].env?.GABI_TESTE_884).toBe('segue');
  });
});
