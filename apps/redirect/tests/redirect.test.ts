import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SITE_PRODUCTION_ORIGIN } from '../../../packages/catalog/src/cloudflare-account';
import worker from '../src/index';
import { redirectLocation, TARGET_ORIGIN } from '../src/redirect';

// Worker de 301 do workers.dev antigo para o domínio novo (#682).

const OLD_ORIGIN = 'https://gabi-archive.beduinigor.workers.dev';
const appRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(appRoot, '../..');

/** Um `wrangler.jsonc` sem as linhas de comentário (não há `//` dentro das strings deles). */
function readJsonc(file: string): Record<string, unknown> {
  return JSON.parse(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !/^\s*\/\//.test(line))
      .join('\n')
  );
}

async function redirect(path: string, init?: RequestInit): Promise<Response> {
  return worker.fetch(new Request(`${OLD_ORIGIN}${path}`, init));
}

describe('redirecionamento 301 (#682)', () => {
  it('o destino é o domínio novo, na raiz', () => {
    expect(TARGET_ORIGIN).toBe('https://s2gabbriela.com');
  });

  it('o destino vem do módulo dos valores da conta e nunca é o endereço antigo (#680)', () => {
    expect(TARGET_ORIGIN).toBe(SITE_PRODUCTION_ORIGIN);
    expect(new URL(TARGET_ORIGIN).host).not.toBe(new URL(OLD_ORIGIN).host);
    expect(new URL(TARGET_ORIGIN).host.endsWith('.workers.dev')).toBe(false);
  });

  it.each([
    ['/', 'https://s2gabbriela.com/'],
    ['/en/about', 'https://s2gabbriela.com/en/about'],
    ['/en/about/', 'https://s2gabbriela.com/en/about/'],
    ['/archive?item=ph-flor-01&lang=en', 'https://s2gabbriela.com/archive?item=ph-flor-01&lang=en'],
    ['/?debug=1', 'https://s2gabbriela.com/?debug=1'],
    // Acento já codificado: segue como chegou, sem decodificar nem codificar de novo.
    ['/trabalhos/caf%C3%A9-s%C3%A3o', 'https://s2gabbriela.com/trabalhos/caf%C3%A9-s%C3%A3o'],
    ['/trabalhos/caf%c3%a9', 'https://s2gabbriela.com/trabalhos/caf%c3%a9'],
    // Acento cru: o parser do URL codifica, como o navegador faria.
    ['/trabalhos/café', 'https://s2gabbriela.com/trabalhos/caf%C3%A9'],
    ['/busca?q=s%C3%A3o%20paulo', 'https://s2gabbriela.com/busca?q=s%C3%A3o%20paulo'],
  ])('%s → %s, status 301', async (path, location) => {
    const response = await redirect(path);
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe(location);
  });

  it.each([
    '//evil.com',
    '//evil.com/x?y=1',
    '///evil.com',
    '/%2F%2Fevil.com',
    '/%2f%2fevil.com/x',
    '/\\evil.com',
    '/\\\\evil.com',
    '/..//evil.com',
    '/@evil.com',
    '/%40evil.com',
    '//user:pass@evil.com/',
  ])('%s não leva a outro domínio', async (path) => {
    const response = await redirect(path);
    expect(response.status).toBe(301);
    const location = response.headers.get('Location') ?? '';
    expect(new URL(location).origin).toBe(TARGET_ORIGIN);
    expect(location.startsWith(`${TARGET_ORIGIN}/`)).toBe(true);
  });

  it('//host vira um caminho do domínio novo, não o host', async () => {
    const response = await redirect('//evil.com/x?y=1');
    expect(response.headers.get('Location')).toBe('https://s2gabbriela.com//evil.com/x?y=1');
  });

  it('o host e os cabeçalhos da requisição não escolhem o destino', async () => {
    const response = await worker.fetch(
      new Request('https://outro.example/en/about?x=1', {
        headers: { Host: 'evil.com', 'X-Forwarded-Host': 'evil.com', Referer: 'https://evil.com/' },
      })
    );
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('https://s2gabbriela.com/en/about?x=1');
  });

  it('HEAD, POST e qualquer método recebem o mesmo 301, sem corpo', async () => {
    for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS']) {
      const response = await redirect('/en/about?x=1', { method });
      expect(response.status, method).toBe(301);
      expect(response.headers.get('Location'), method).toBe('https://s2gabbriela.com/en/about?x=1');
      expect(response.body, method).toBeNull();
    }
  });

  it('o 301 leva um Cache-Control finito', async () => {
    const response = await redirect('/');
    expect(response.headers.get('Cache-Control')).toBe('max-age=3600');
  });

  it('no próprio domínio novo, 500 sem cache em vez de um laço de 301', async () => {
    const response = await worker.fetch(new Request(`${TARGET_ORIGIN}/en/about`));
    expect(response.status).toBe(500);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('a defesa do fim manda para a raiz um resultado fora do domínio novo', () => {
    // Um Worker nunca recebe um URL assim; o caminho sem `/` inicial simula a falha que a
    // conferência barra (`https://s2gabbriela.com` + `evil@x.com` teria o host `x.com`).
    expect(redirectLocation('mailto:evil@x.com')).toBe('https://s2gabbriela.com/');
  });
});

describe('config do Worker de 301 (#682)', () => {
  const config = readJsonc(join(appRoot, 'wrangler.jsonc'));

  it('só as chaves do Worker mínimo: sem bindings, assets, vars, rotas nem envs', () => {
    expect(Object.keys(config).sort()).toEqual([
      '$schema',
      'account_id',
      'compatibility_date',
      'main',
      'name',
      'preview_urls',
      'workers_dev',
    ]);
  });

  it('o Worker gabi-archive da conta antiga, no workers.dev e sem URLs de versão', () => {
    expect(config.name).toBe('gabi-archive');
    // A conta antiga, fixa: o módulo `cloudflare-account.ts` vai para a conta nova na troca (#687).
    expect(config.account_id).toBe('370d5c101aea1e534bbffe2ef0c7850c');
    expect(config.main).toBe('src/index.ts');
    expect(config.workers_dev).toBe(true);
    expect(config.preview_urls).toBe(false);
  });

  it('o pacote não publica nada: sem script de wrangler nem dependência de produção', () => {
    const pkg = JSON.parse(readFileSync(join(appRoot, 'package.json'), 'utf8'));
    expect(Object.values(pkg.scripts as Record<string, string>).join('\n')).not.toMatch(
      /wrangler|deploy|upload/
    );
    expect(pkg.dependencies).toBeUndefined();
  });

  it('nenhum script, workflow ou config do site aponta para esta config', () => {
    const files = [
      'package.json',
      'apps/web/package.json',
      'apps/admin/package.json',
      'apps/web/wrangler.jsonc',
      'apps/admin/wrangler.toml',
      ...readdirSync(join(repoRoot, '.github/workflows')).map(
        (name) => `.github/workflows/${name}`
      ),
      'scripts/ci/promote.mjs',
    ];
    for (const file of files) {
      expect(readFileSync(join(repoRoot, file), 'utf8'), file).not.toMatch(
        /apps\/redirect|@gabi\/redirect/
      );
    }
    // O site continua publicando a própria config, com o entrypoint do Astro.
    const site = readJsonc(join(repoRoot, 'apps/web/wrangler.jsonc'));
    expect(site.main).not.toBe(config.main);
  });
});
