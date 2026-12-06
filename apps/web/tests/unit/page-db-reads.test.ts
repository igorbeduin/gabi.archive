import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// #742 (ADR 011): o Astro manda a resposta em streaming. Só o frontmatter da página roda antes do
// primeiro byte; o de um componente (o `Layout`, um `pages-content/*`, ou uma página importada por
// outra) roda depois, e uma leitura do banco que falha ali sai numa página 200 cortada, não no 503
// `no-store` do middleware. Por isso toda leitura do banco fica no frontmatter de uma página em
// `src/pages/`, e os dados descem por prop.

const webRoot = resolve(import.meta.dirname, '../..');
const srcDir = join(webRoot, 'src');
const pagesDir = join(srcDir, 'pages');

/**
 * Arquivos (relativos a `apps/web/`) fora de `src/pages/` que podem tocar em `locals.db`:
 * - `src/middleware.ts` cria o banco da requisição (`context.locals.db = createDb(…)`) e não lê
 *   documento nenhum.
 */
const ALLOWED = ['src/middleware.ts'];

const SOURCE_EXT = /\.(?:astro|ts|tsx|js|mjs|jsx|svelte|vue)$/;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return walk(path);
    }
    return SOURCE_EXT.test(entry.name) ? [path] : [];
  });
}

/**
 * Linhas (a partir de 1) que usam o banco da requisição: `locals.db`, `locals?.db`,
 * `locals['db']` ou uma desestruturação de `db` de `Astro.locals` (`const { db } = Astro.locals`).
 * Limites: comentário conta como código (acusa a mais), e um apelido de `Astro.locals`
 * (`const l = Astro.locals; l.db`) não é pego.
 */
function dbUses(source: string): number[] {
  const patterns = [
    /\blocals\s*(?:\?\.|!?\.)\s*db\b/g,
    /\blocals\s*(?:\?\.)?\s*\[\s*['"`]db['"`]\s*\]/g,
    /\{[^{}]*\bdb\b[^{}]*\}\s*=\s*(?:Astro\s*\.\s*)?locals\b/g,
  ];
  const lines = new Set<number>();
  for (const pattern of patterns) {
    for (const m of source.matchAll(pattern)) {
      lines.add(source.slice(0, m.index).split('\n').length);
    }
  }
  return [...lines].sort((a, b) => a - b);
}

/** Chamadas ao banco da página (`Astro.locals.db.catalog('archive')`), sem espaços. */
function dbCalls(source: string): string[] {
  const calls = source.matchAll(/\bAstro\.locals\.db\.(\w+)\(([^()]*)\)/g);
  return [...new Set([...calls].map((m) => `${m[1]}(${m[2].replace(/\s+/g, '')})`))].sort();
}

/** Imports de `.astro` relativos que caem em `src/pages/`. */
function importedPages(file: string, source: string): string[] {
  const specifiers = [...source.matchAll(/^\s*import\s+[\w$]+\s+from\s+['"]([^'"]+\.astro)['"]/gm)];
  return specifiers
    .map((m) => m[1])
    .filter((spec) => spec.startsWith('.'))
    .map((spec) => resolve(dirname(file), spec))
    .filter((path) => path.startsWith(`${pagesDir}/`));
}

const files = walk(srcDir);
const rel = (path: string) => relative(webRoot, path);

/** O que falta em `file` (que importa a página `page`) para as leituras dela virem antes. */
function missingReads(file: string, source: string, page: string): string[] {
  const needed = dbCalls(readFileSync(page, 'utf8'));
  if (!file.startsWith(`${pagesDir}/`)) {
    return needed.length > 0 ? [`${rel(file)} importa ${rel(page)}, que lê o banco`] : [];
  }
  const done = new Set(dbCalls(source));
  return needed
    .filter((call) => !done.has(call))
    .map((call) => `${rel(file)} não lê ${call} antes de ${rel(page)}`);
}

describe('leituras do banco só no frontmatter das páginas (#742)', () => {
  it('a varredura acha os arquivos e reconhece as formas de usar o banco', () => {
    expect(files.some((f) => rel(f) === 'src/layouts/Layout.astro')).toBe(true);
    expect(dbUses('const s = await Astro.locals.db.site();')).toEqual([1]);
    expect(dbUses('x\nawait Astro.locals?.db.catalog("archive")')).toEqual([2]);
    expect(dbUses("const d = Astro.locals['db'];")).toEqual([1]);
    expect(dbUses('const { db, locale } = Astro.locals;')).toEqual([1]);
    expect(dbUses('const { locale } = Astro.locals;')).toEqual([]);
    expect(
      dbCalls("await Promise.all([Astro.locals.db.site(), Astro.locals.db.catalog( 'x' )])")
    ).toEqual(["catalog('x')", 'site()']);
  });

  it('nenhum arquivo fora de `src/pages/` lê o banco da requisição', () => {
    const offenders = files
      .filter((file) => !file.startsWith(`${pagesDir}/`) && !ALLOWED.includes(rel(file)))
      .flatMap((file) => dbUses(readFileSync(file, 'utf8')).map((line) => `${rel(file)}:${line}`));
    expect(offenders, 'leia no frontmatter da página e passe por prop (ADR 011, #742)').toEqual([]);
  });

  it('a exceção da lista ainda existe e ainda usa o banco', () => {
    for (const allowed of ALLOWED) {
      expect(dbUses(readFileSync(join(webRoot, allowed), 'utf8')).length).toBeGreaterThan(0);
    }
  });

  it('uma página importada por outra (as de `pages/en/`) tem as leituras dela feitas antes, na que importa', () => {
    const checked: string[] = [];
    const missing: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      for (const page of importedPages(file, source)) {
        missing.push(...missingReads(file, source, page));
        checked.push(rel(file));
      }
    }
    expect(checked).toContain('src/pages/en/about.astro');
    expect(missing).toEqual([]);
  });
});
