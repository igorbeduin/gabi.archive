import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ACCESS_ADMIN_AUD,
  ACCESS_TEAM_DOMAIN,
  ADMIN_PAGES_PROJECT,
  ADMIN_PRODUCTION_HOST,
  CLOUDFLARE_ACCOUNT_ID,
  R2_PUBLIC_HOST,
  R2_PUBLIC_ORIGIN,
  SITE_BETA_ORIGIN,
  SITE_PRODUCTION_ORIGIN,
  SITE_WORKER_NAME,
  WORKERS_SUBDOMAIN,
} from '../src/cloudflare-account.ts';

/**
 * #680: cada valor da conta, dos hosts e do login mora uma vez só, em
 * `src/cloudflare-account.ts`. Onde não dá para importar (`wrangler.*`, workflow, `.env.example`),
 * este teste compara o valor escrito com o do módulo; e nenhum código que executa repete o valor
 * fora de comentário. A lista de onde cada valor mora: `docs/deploy/valores-da-conta.md`.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const MODULE_PATH = 'packages/catalog/src/cloudflare-account.ts';

type Check = { file: string; key: string; expected: string; read: (text: string) => string[] };

/** `KEY = "valor"` (TOML), `KEY: valor` (YAML) e `KEY=valor` (`.env`, comentado ou não). */
function assignments(key: string): (text: string) => string[] {
  const pattern = new RegExp(`^[ \\t]*#?[ \\t]*${key}[ \\t]*[=:][ \\t]*"?([^"\\s]+)"?`, 'gm');
  return (text) => [...text.matchAll(pattern)].map((match) => match[1] ?? '');
}

/** O `name` do `env.production` do `wrangler.jsonc` (a primeira chave do bloco). */
function productionWorkerName(text: string): string[] {
  const match = /"production"\s*:\s*\{\s*"name"\s*:\s*"([^"]+)"/.exec(text);
  return match?.[1] ? [match[1]] : [];
}

/** O `name` do topo do `wrangler.toml` (o projeto do Pages). */
function topLevelName(text: string): string[] {
  const match = /^name[ \t]*=[ \t]*"([^"]+)"/m.exec(text);
  return match?.[1] ? [match[1]] : [];
}

const CHECKS: Check[] = [
  {
    file: 'apps/admin/wrangler.toml',
    key: 'name',
    expected: ADMIN_PAGES_PROJECT,
    read: topLevelName,
  },
  {
    file: 'apps/admin/wrangler.toml',
    key: 'CF_ACCESS_TEAM_DOMAIN',
    expected: ACCESS_TEAM_DOMAIN,
    read: assignments('CF_ACCESS_TEAM_DOMAIN'),
  },
  {
    file: 'apps/admin/wrangler.toml',
    key: 'CF_ACCESS_AUD',
    expected: ACCESS_ADMIN_AUD,
    read: assignments('CF_ACCESS_AUD'),
  },
  {
    file: 'apps/admin/wrangler.toml',
    key: 'PUBLIC_MEDIA_BASE_URL',
    expected: R2_PUBLIC_ORIGIN,
    read: assignments('PUBLIC_MEDIA_BASE_URL'),
  },
  {
    file: 'apps/admin/wrangler.toml',
    key: 'PUBLIC_SITE_ORIGIN',
    expected: SITE_PRODUCTION_ORIGIN,
    read: assignments('PUBLIC_SITE_ORIGIN'),
  },
  {
    file: 'apps/web/wrangler.jsonc',
    key: 'env.production.name',
    expected: SITE_WORKER_NAME,
    read: productionWorkerName,
  },
  {
    file: '.github/workflows/deploy-admin.yml',
    key: 'PUBLIC_SITE_ORIGIN',
    expected: SITE_BETA_ORIGIN,
    read: assignments('PUBLIC_SITE_ORIGIN'),
  },
  {
    file: '.env.example',
    key: 'CLOUDFLARE_ACCOUNT_ID',
    expected: CLOUDFLARE_ACCOUNT_ID,
    read: assignments('CLOUDFLARE_ACCOUNT_ID'),
  },
  {
    file: '.env.example',
    key: 'PUBLIC_MEDIA_BASE_URL',
    expected: R2_PUBLIC_ORIGIN,
    read: assignments('PUBLIC_MEDIA_BASE_URL'),
  },
  {
    file: '.env.example',
    key: 'PUBLIC_MEDIA_MANIFEST_BASE',
    expected: `${R2_PUBLIC_ORIGIN}/catalogs`,
    read: assignments('PUBLIC_MEDIA_MANIFEST_BASE'),
  },
  {
    file: '.env.example',
    key: 'PUBLIC_SITE_ORIGIN',
    expected: SITE_PRODUCTION_ORIGIN,
    read: assignments('PUBLIC_SITE_ORIGIN'),
  },
  {
    file: '.env.example',
    key: 'PUBLIC_CANONICAL_ORIGIN',
    expected: SITE_PRODUCTION_ORIGIN,
    read: assignments('PUBLIC_CANONICAL_ORIGIN'),
  },
  {
    file: 'apps/admin/.env.example',
    key: 'PUBLIC_MEDIA_BASE_URL',
    expected: R2_PUBLIC_ORIGIN,
    read: assignments('PUBLIC_MEDIA_BASE_URL'),
  },
  {
    file: 'apps/admin/.env.example',
    key: 'PUBLIC_MEDIA_MANIFEST_BASE',
    expected: `${R2_PUBLIC_ORIGIN}/catalogs`,
    read: assignments('PUBLIC_MEDIA_MANIFEST_BASE'),
  },
  {
    file: 'apps/admin/.env.example',
    key: 'PUBLIC_SITE_ORIGIN',
    expected: SITE_PRODUCTION_ORIGIN,
    read: assignments('PUBLIC_SITE_ORIGIN'),
  },
];

/** As divergências entre os arquivos de configuração e o módulo; chave ausente também diverge. */
function divergences(readFile: (file: string) => string): string[] {
  const found: string[] = [];
  for (const check of CHECKS) {
    const values = check.read(readFile(check.file));
    if (values.length === 0) {
      found.push(`${check.file}: ${check.key} ausente`);
    }
    for (const value of values) {
      if (value !== check.expected) {
        found.push(`${check.file}: ${check.key} diverge do módulo`);
      }
    }
  }
  return found;
}

const readRepoFile = (file: string): string => readFileSync(path.join(ROOT, file), 'utf8');

/** Valores que não podem aparecer em código que executa fora do módulo (os hosts vêm juntos). */
const ACCOUNT_VALUES = [
  CLOUDFLARE_ACCOUNT_ID,
  WORKERS_SUBDOMAIN,
  ADMIN_PRODUCTION_HOST,
  ACCESS_TEAM_DOMAIN,
  ACCESS_ADMIN_AUD,
  R2_PUBLIC_HOST,
];

const CODE_FILE = /\.(?:[cm]?[jt]sx?|astro)$/;
/** Testes, specs e stories comparam com valores escritos de propósito. */
const NOT_RUNTIME = /(?:^|\/)tests?\/|\.(?:test|spec|stories)\.[^/]+$/;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*|#|<!--)/;

/** As linhas de código (não comentário) que repetem um valor da conta. */
function codeRepeats(file: string, text: string): string[] {
  if (file === MODULE_PATH || !CODE_FILE.test(file) || NOT_RUNTIME.test(file)) {
    return [];
  }
  return text
    .split('\n')
    .flatMap((line, index) =>
      !COMMENT_LINE.test(line) && ACCOUNT_VALUES.some((value) => line.includes(value))
        ? [`${file}:${index + 1}`]
        : []
    );
}

/**
 * Teto do teste que roda o `git ls-files` e lê o repositório inteiro: com a máquina carregada, os
 * 5 s padrão do Vitest ficam no limite (#746). Mesma convenção do `CLI_TIMEOUT` do pacote.
 */
const GIT_TIMEOUT = 30_000;

describe('valores da conta num lugar só (#680)', () => {
  it('os wrangler.*, o workflow do admin e os .env.example batem com o módulo', () => {
    expect(divergences(readRepoFile)).toEqual([]);
  });

  it('a guarda acusa um wrangler.* ou workflow com valor trocado', () => {
    const swapped: Record<string, [string, string]> = {
      'apps/admin/wrangler.toml': [ACCESS_ADMIN_AUD, 'f'.repeat(64)],
      'apps/web/wrangler.jsonc': [`"name": "${SITE_WORKER_NAME}"`, '"name": "outro-worker"'],
      '.github/workflows/deploy-admin.yml': [SITE_BETA_ORIGIN, 'https://beta-outro.example'],
    };
    const found = divergences((file) => {
      const text = readRepoFile(file);
      const swap = swapped[file];
      return swap ? text.replace(swap[0], swap[1]) : text;
    });
    expect(found).toEqual([
      'apps/admin/wrangler.toml: CF_ACCESS_AUD diverge do módulo',
      'apps/web/wrangler.jsonc: env.production.name diverge do módulo',
      '.github/workflows/deploy-admin.yml: PUBLIC_SITE_ORIGIN diverge do módulo',
    ]);
  });

  it('a guarda acusa uma chave que sumiu do arquivo', () => {
    const found = divergences((file) =>
      file === 'apps/admin/wrangler.toml'
        ? readRepoFile(file).replace(/^CF_ACCESS_TEAM_DOMAIN.*$/m, '')
        : readRepoFile(file)
    );
    expect(found).toEqual(['apps/admin/wrangler.toml: CF_ACCESS_TEAM_DOMAIN ausente']);
  });

  it('nenhum código que executa repete um valor da conta fora do módulo', {
    timeout: GIT_TIMEOUT,
  }, () => {
    const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
      .split('\0')
      .filter((file) => file && CODE_FILE.test(file));
    const repeats = files.flatMap((file) => codeRepeats(file, readRepoFile(file)));
    expect(repeats).toEqual([]);
  });

  it('a varredura acusa o valor em código e deixa passar comentário e teste', () => {
    const code = `// ${SITE_PRODUCTION_ORIGIN}\nconst base = '${R2_PUBLIC_ORIGIN}';\n`;
    expect(codeRepeats('apps/web/src/lib/x.ts', code)).toEqual(['apps/web/src/lib/x.ts:2']);
    expect(codeRepeats('apps/web/tests/unit/x.test.ts', code)).toEqual([]);
    expect(codeRepeats(MODULE_PATH, code)).toEqual([]);
  });
});
