// @vitest-environment node
// O astro.config puxa o esbuild, que não roda no jsdom.
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildSiteOrigin } from '../../src/lib/build-site-origin';
import {
  DEFAULT_SITE_ORIGIN,
  resolveSiteOrigin,
  SITE_ORIGIN_VAR,
  siteOriginProblem,
} from '../../src/lib/site-origin';

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WEB_ROOT = resolve(import.meta.dirname, '../..');

// A origem que o site anuncia (#653): o `site` do astro.config vem de `PUBLIC_CANONICAL_ORIGIN`,
// com o `workers.dev` de produção como padrão, e nunca mais o host `gabi.archive`, que não resolve.

describe('resolveSiteOrigin', () => {
  it('sem a variável (ou vazia), a origem de produção do workers.dev', () => {
    expect(DEFAULT_SITE_ORIGIN).toBe('https://s2gabbriela.com');
    expect(resolveSiteOrigin({})).toBe(DEFAULT_SITE_ORIGIN);
    expect(resolveSiteOrigin({ [SITE_ORIGIN_VAR]: '   ' })).toBe(DEFAULT_SITE_ORIGIN);
  });

  it('aceita outra origem https e a normaliza: sem barra final, host em minúsculas', () => {
    expect(resolveSiteOrigin({ [SITE_ORIGIN_VAR]: 'https://exemplo.com.br' })).toBe(
      'https://exemplo.com.br'
    );
    expect(resolveSiteOrigin({ [SITE_ORIGIN_VAR]: ' https://Exemplo.COM.br/ ' })).toBe(
      'https://exemplo.com.br'
    );
    // A porta padrão some; outra porta é recusada (abaixo).
    expect(resolveSiteOrigin({ [SITE_ORIGIN_VAR]: 'https://exemplo.com.br:443/' })).toBe(
      'https://exemplo.com.br'
    );
  });

  it('recusa o que não é origem https pública, com a mensagem do build', () => {
    for (const value of [
      's2gabbriela.com',
      '/en',
      'http://s2gabbriela.com',
      'https://exemplo.com.br/en',
      'https://exemplo.com.br/?x=1',
      'https://exemplo.com.br/#topo',
      'https://localhost:4321',
      'https://127.0.0.1',
    ]) {
      expect(siteOriginProblem(value), value).toBeTypeOf('string');
      expect(() => resolveSiteOrigin({ [SITE_ORIGIN_VAR]: value }), value).toThrow(
        /^Origem do site recusada \(#653\): PUBLIC_CANONICAL_ORIGIN /
      );
    }
  });

  it('recusa os hosts atrás do Access, o host antigo e o que não é domínio público', () => {
    const cases: Array<[string, RegExp]> = [
      ['https://beta-gabi-archive.s2gabbriela.workers.dev', /beta ou uma URL de versão/],
      ['https://0a1b2c3d-gabi-archive.s2gabbriela.workers.dev', /beta ou uma URL de versão/],
      ['https://BETA-gabi-archive.s2gabbriela.workers.dev/', /beta ou uma URL de versão/],
      ['https://admin.s2gabbriela.com', /é o admin/],
      ['https://x.admin.s2gabbriela.com', /é o admin/],
      ['https://s2gabbriela-admin.pages.dev', /é o admin/],
      ['https://beta.s2gabbriela-admin.pages.dev', /é o admin/],
      ['https://gabi.archive', /host antigo/],
      ['https://www.gabi.archive', /host antigo/],
      ['https://exemplo.com.br:8443', /porta fora do padrão/],
      ['https://exemplo.com.br.', /terminar em ponto/],
      ['https://s2gabbriela.com.', /terminar em ponto/],
      ['https://10.0.0.1', /endereço IP/],
      ['https://192.168.0.1', /endereço IP/],
      ['https://169.254.1.1', /endereço IP/],
      ['https://[fe80::1]', /endereço IP/],
      ['https://intranet', /domínio com ponto/],
    ];
    for (const [value, reason] of cases) {
      const problem = siteOriginProblem(value) ?? '';
      expect(problem, value).toMatch(reason);
      // Só a origem na mensagem.
      expect(problem, value).toMatch(new RegExp(`: ${escapeRegExp(new URL(value).origin)}$`));
      expect(() => resolveSiteOrigin({ [SITE_ORIGIN_VAR]: value }), value).toThrow(reason);
    }
    // A produção e um domínio próprio continuam aceitos.
    expect(siteOriginProblem(DEFAULT_SITE_ORIGIN)).toBeUndefined();
    expect(siteOriginProblem('https://gabi-archive.com.br')).toBeUndefined();
  });

  it('usuário, senha e query não vão para o log', () => {
    const problem = siteOriginProblem('https://u:segredo@exemplo.com.br/?t=abc') ?? '';
    expect(problem).toContain('usuário nem senha');
    expect(problem).not.toMatch(/segredo|t=abc|u:/);
  });
});

// Importar o astro.config carrega o Astro, o Vite e o adapter: segundos, mais sob a suíte inteira.
describe('astro.config.mjs', { timeout: 60_000 }, () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function loadConfig() {
    vi.resetModules();
    return (await import('../../astro.config.mjs')).default;
  }

  it('o `site` é a origem configurada, e não o host `gabi.archive`', async () => {
    vi.stubEnv(SITE_ORIGIN_VAR, '');
    const config = await loadConfig();
    expect(config.site).toBe(DEFAULT_SITE_ORIGIN);
    expect(new URL(config.site ?? '').hostname).not.toBe('gabi.archive');

    vi.stubEnv(SITE_ORIGIN_VAR, 'https://exemplo.com.br/');
    expect((await loadConfig()).site).toBe('https://exemplo.com.br');
  });

  it('o `buildSiteOrigin` dos E2E dá a mesma origem que a config', async () => {
    vi.stubEnv(SITE_ORIGIN_VAR, 'https://exemplo.com.br');
    expect(buildSiteOrigin(WEB_ROOT)).toBe((await loadConfig()).site);
  });

  it('valor inválido para o build na config', async () => {
    vi.stubEnv(SITE_ORIGIN_VAR, 'http://exemplo.com.br');
    await expect(loadConfig()).rejects.toThrow(
      'Origem do site recusada (#653): PUBLIC_CANONICAL_ORIGIN precisa ser https'
    );
  });
});
