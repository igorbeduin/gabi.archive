// Varredura do repositório para o `agent:quality` (#176): quais arquivos entram nas regras de
// dependência e na catraca de complexidade, e o relatório do Biome. Separada do `quality-checks.ts`
// para o teste rodar a mesma varredura sobre o repositório real.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { complexityCounts, type SourceFile } from './quality.ts';

/**
 * Código do repositório: os apps (fonte, Functions, scripts, testes e Storybook), o catálogo,
 * os estilos e os scripts da raiz. Tirar uma pasta daqui é decisão do dono (roteiro, passo 4).
 */
export const SOURCE_DIRS = [
  'apps/web/src',
  'apps/web/scripts',
  'apps/web/tests',
  'apps/web/.storybook',
  'apps/admin/src',
  'apps/admin/functions',
  'apps/admin/scripts',
  'apps/admin/tests',
  'apps/redirect/src',
  'apps/redirect/tests',
  'packages/catalog/src',
  'packages/catalog/scripts',
  'packages/catalog/tests',
  'packages/styles',
  'scripts',
];
/** Arquivos soltos que também são código. */
export const SOURCE_FILES = ['apps/web/astro.config.mjs', 'apps/admin/astro.config.mjs'];
/** As extensões que o Biome analisa, e o frontmatter dos `.astro` (a regra de dependência vale lá). */
export const SOURCE = /\.(ts|mts|cts|tsx|js|mjs|cjs|jsx|astro)$/;
/** Pastas geradas: nunca são fonte. */
const GENERATED = new Set(['node_modules', 'dist', '.astro', 'test-results', 'playwright-report']);

/** Arquivos de uma pasta, recursivo; pula pastas geradas e links simbólicos (nada fora do repositório). */
function walk(root: string, dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isSymbolicLink()) {
      return [];
    }
    if (entry.isDirectory()) {
      return GENERATED.has(entry.name) ? [] : walk(root, path);
    }
    return SOURCE.test(entry.name) ? [path] : [];
  });
}

/** Os arquivos de código do repositório, com o texto. */
export function repoSources(root: string): SourceFile[] {
  return [...SOURCE_DIRS.flatMap((dir) => walk(root, dir)), ...SOURCE_FILES]
    .sort()
    .map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
}

/** Funções acima do teto por arquivo, pelo Biome do projeto (nunca `npx`, que baixaria outro pacote). */
export function biomeComplexity(root: string): Record<string, number> {
  let out: string;
  try {
    out = execFileSync(
      join(root, 'node_modules/.bin/biome'),
      [
        'lint',
        '--only=complexity/noExcessiveCognitiveComplexity',
        '--reporter=json',
        '--max-diagnostics=none',
        ...SOURCE_DIRS,
        ...SOURCE_FILES,
      ],
      {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'ignore'],
      }
    );
  } catch (error) {
    out = String((error as { stdout?: unknown }).stdout ?? '');
  }
  let report: unknown;
  try {
    report = JSON.parse(out);
  } catch {
    report = null;
  }
  return complexityCounts(report);
}
