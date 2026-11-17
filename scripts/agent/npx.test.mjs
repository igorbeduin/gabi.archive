import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * #451: sem o binário no `node_modules`, `npx <nome>` baixa e executa do
 * registro qualquer pacote com aquele nome (o `biome@0.3.3`, duas vezes em
 * 13/11/2026). O `.npmrc` da raiz faz o `npx` recusar o download, e roteiros,
 * `AGENTS.md` e workflows só usam `npx` para dependências locais ou com
 * `--no-install`. `docs/specs/` e `docs/history/` são históricos e ficam fora.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

/** Dependências do próprio projeto que os roteiros e o CI chamam pelo `npx`. */
const LOCAL_TOOLS = new Set(['playwright', 'wrangler', 'astro']);
/** Flags que mandam o `npx` instalar sem perguntar ou trocam o pacote executado. */
const INSTALLING_FLAGS = new Set(['-y', '--yes', '-p', '--package']);

/** Chamadas `npx` (ou `npm exec`/`npm x`) de `text` que podem baixar do registro. */
const unsafeNpx = (text) =>
  [...text.matchAll(/\b(?:npx|npm (?:exec|x))((?:\s+--?[\w-]+(?:=\S+)?)*)\s+([@\w][\w@./-]*)/g)]
    .filter(([, flags, name]) => {
      const list = flags.trim().split(/\s+/).filter(Boolean);
      const installs = list.some((f) => INSTALLING_FLAGS.has(f.split('=')[0]));
      return installs || (!list.includes('--no-install') && !LOCAL_TOOLS.has(name));
    })
    .map(([call]) => call.trim());

/** Arquivos varridos: os roteiros, o `AGENTS.md` e os workflows. */
const scanned = () => [
  'AGENTS.md',
  ...readdirSync(join(ROOT, '.claude/commands'))
    .filter((f) => f.endsWith('.md'))
    .map((f) => `.claude/commands/${f}`),
  ...readdirSync(join(ROOT, '.github/workflows'))
    .filter((f) => /\.ya?ml$/.test(f))
    .map((f) => `.github/workflows/${f}`),
];

describe('npx nunca baixa do registro (#451)', () => {
  it('o .npmrc da raiz tem yes=false, e nada depois o desfaz', () => {
    const values = read('.npmrc')
      .split('\n')
      .map((line) => line.trim().match(/^yes\s*=\s*(\S+)$/)?.[1])
      .filter(Boolean);
    assert.equal(values.at(-1), 'false', `.npmrc: yes=${values.at(-1)}`);
  });

  it('roteiros, AGENTS.md e workflows só usam npx de dependência local ou com --no-install', () => {
    const files = scanned();
    assert.ok(files.includes('.claude/commands/work-next-issue.md'));
    assert.ok(files.includes('.github/workflows/ci.yml'));
    const hits = files.flatMap((path) => unsafeNpx(read(path)).map((call) => `${path}: ${call}`));
    assert.deepEqual(hits, []);
  });

  it('as dependências locais da exceção são mesmo do projeto', () => {
    const lock = JSON.parse(read('package-lock.json'));
    for (const tool of LOCAL_TOOLS) {
      assert.ok(lock.packages[`node_modules/${tool}`], `${tool} no package-lock.json`);
    }
  });

  it('a regra está escrita no AGENTS.md e nos dois roteiros', () => {
    for (const path of [
      'AGENTS.md',
      '.claude/commands/work-next-issue.md',
      '.claude/commands/work-next-issue-local.md',
    ]) {
      const text = read(path);
      assert.match(text, /#451/, path);
      assert.match(text, /nunca (?:por )?`npx <ferramenta>`/i, path);
      assert.match(text, /`\.\/node_modules\/\.bin\//, path);
    }
    assert.match(read('AGENTS.md'), /depois do `npm ci`/);
    assert.match(read('.claude/commands/work-next-issue.md'), /só depois do `npm ci`/);
  });

  it('o detector pega o nome solto e as flags que instalam; deixa passar o resto', () => {
    assert.deepEqual(unsafeNpx('rode `npx biome check .`'), ['npx biome']);
    assert.deepEqual(unsafeNpx('`npx @biomejs/biome check`'), ['npx @biomejs/biome']);
    assert.deepEqual(unsafeNpx('`npm exec prettier`'), ['npm exec prettier']);
    assert.deepEqual(unsafeNpx('`npx -y playwright test`'), ['npx -y playwright']);
    assert.deepEqual(unsafeNpx('`npx --yes=true astro`'), ['npx --yes=true astro']);
    assert.deepEqual(unsafeNpx('`npx --package=biome biome`'), ['npx --package=biome biome']);
    assert.deepEqual(unsafeNpx('`npx --no-install biome check`'), []);
    assert.deepEqual(unsafeNpx('run: npx playwright install --with-deps chromium'), []);
    assert.deepEqual(unsafeNpx('`npx astro dev stop` e `npx wrangler r2`'), []);
    assert.deepEqual(unsafeNpx('nunca `npx <ferramenta>`'), []);
  });
});
