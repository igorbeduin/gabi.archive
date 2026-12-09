import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * JS do cliente sem o barrel do `@gabi/catalog` (#561, AGENTS.md): os `<script>` dos `.astro` e
 * todo módulo do site que eles importam só usam os subpaths de módulo folha de `CLIENT_SUBPATHS`.
 * Todo o resto do pacote fica fora, até por `import()`: o barrel, o `/schemas` (zod; o
 * `music-player` valida a playlist com o `/music-playlist`, #788) e qualquer subpath novo que não
 * entre na lista. `/fetch` e `/ingest` (Node) só entram depois de um `import()` tardio no caminho.
 * Imports só de tipo somem no build e não contam. O frontmatter roda no servidor e fica de fora.
 */
const WEB = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = join(WEB, 'src');

/**
 * Os subpaths do `@gabi/catalog` permitidos no cliente: a mesma lista do `CLIENT_SUBPATHS` de
 * `packages/catalog/tests/client-subpaths.test.ts`, que prova que nenhum deles alcança o zod nem o
 * barrel. Um teste abaixo confere que as duas listas são iguais.
 */
const CLIENT_SUBPATHS = [
  './locale',
  './hex-color',
  './music-playlist',
  './db-paths',
  './resolve-url',
  './site-colors',
  './sparkles',
  './sparkle-motion',
];
const ALLOWED = new Set(CLIENT_SUBPATHS.map((subpath) => `@gabi/catalog${subpath.slice(1)}`));

/** Os subpaths que levam Node: só por `import()` tardio. */
const LATE_ONLY = /^@gabi\/catalog\/(fetch|ingest)$/;

interface ModuleImport {
  specifier: string;
  dynamic: boolean;
}

// O mesmo leitor está em `packages/catalog/tests/client-subpaths.test.ts`: os dois testes não
// importam um do outro (pacotes diferentes). A diferença no `import { type A }` é proposital e vem
// do tsconfig de cada pacote: aqui o `astro/tsconfigs/strict` liga `verbatimModuleSyntax`, e o
// build transforma `import { type A } from 'x'` em `import 'x'`, que ainda carrega o módulo; no
// catalog, sem `verbatimModuleSyntax`, ele some.

/** `export { type A, type B }`: todos os nomes são `type`. */
function allTypes(elements: ts.NodeArray<ts.ExportSpecifier>): boolean {
  return elements.length > 0 && elements.every((element) => element.isTypeOnly);
}

/**
 * O especificador de um import ou reexport de valor; `null` se só leva tipos ou não é um. Só o
 * `import type …` some; `import { type A }` vira `import '…'` (`verbatimModuleSyntax`) e conta.
 */
function staticSpecifier(node: ts.Node): string | null {
  if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
    return node.importClause?.isTypeOnly ? null : node.moduleSpecifier.text;
  }
  if (
    ts.isExportDeclaration(node) &&
    node.moduleSpecifier &&
    ts.isStringLiteral(node.moduleSpecifier)
  ) {
    const clause = node.exportClause;
    const namedTypesOnly =
      clause !== undefined && ts.isNamedExports(clause) && allTypes(clause.elements);
    return node.isTypeOnly || namedTypesOnly ? null : node.moduleSpecifier.text;
  }
  return null;
}

/**
 * Os imports de valor de um módulo, lidos pelo AST do TypeScript: `import … from`, `import '…'`,
 * `export … from` e `import('…')` (`dynamic: true`). `import type`, `export type` e
 * `export { type A }` somem no build e ficam de fora; `import { type A }` conta (veja acima). Um `import()` cujo
 * argumento não é texto literal lança erro: não dá para saber o que ele carrega.
 */
function moduleImports(source: string, fileName = 'module.ts'): ModuleImport[] {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const found: ModuleImport[] = [];
  const visit = (node: ts.Node) => {
    const specifier = staticSpecifier(node);
    if (specifier !== null) {
      found.push({ specifier, dynamic: false });
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (!argument || !ts.isStringLiteralLike(argument)) {
        throw new Error(`${fileName}: import() sem texto literal: ${node.getText(file)}`);
      }
      found.push({ specifier: argument.text, dynamic: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/**
 * Os aliases do `paths` do `tsconfig.json` (`@ui/*` → `src/components/ui/`), sem os do
 * `@gabi/catalog`, que o teste trata pelo nome.
 */
function tsconfigAliases(): [prefix: string, dir: string][] {
  const { config, error } = ts.readConfigFile(join(WEB, 'tsconfig.json'), ts.sys.readFile);
  if (error) {
    throw new Error(ts.flattenDiagnosticMessageText(error.messageText, '\n'));
  }
  const paths: Record<string, string[]> = config.compilerOptions.paths;
  return Object.entries(paths)
    .filter(([key]) => key.endsWith('/*') && !key.startsWith('@gabi/catalog'))
    .map(([key, [target]]) => [key.slice(0, -1), resolve(WEB, target.slice(0, -1))]);
}

const ALIASES = tsconfigAliases();

function astroFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return astroFiles(path);
    }
    return path.endsWith('.astro') ? [path] : [];
  });
}

/** O conteúdo dos `<script>` processados pelo Astro (sem `is:inline` nem JSON-LD). */
function clientScripts(astro: string): string[] {
  return [...astro.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script>/g)]
    .filter(([, attrs = '']) => !/is:inline|type="application\/ld\+json"/.test(attrs))
    .map(([, , body]) => body);
}

/** O arquivo de um import relativo ou de alias; `null` para pacotes. */
function resolveLocal(from: string, specifier: string): string | null {
  const alias = ALIASES.find(([prefix]) => specifier.startsWith(prefix));
  const base = alias
    ? join(alias[1], specifier.slice(alias[0].length))
    : specifier.startsWith('.')
      ? resolve(dirname(from), specifier)
      : null;
  if (base === null) {
    return null;
  }
  return (
    [base, `${base}.ts`, join(base, 'index.ts')].find(
      (candidate) => existsSync(candidate) && /\.(ts|js|mjs)$/.test(candidate)
    ) ?? null
  );
}

/**
 * Por que `specifier` não pode estar aqui (`''` para o barrel ou um subpath só tardio), ou `null`.
 * `late`: o caminho até aqui já passou por um `import()`.
 */
function catalogProblem(specifier: string, late: boolean): string | null {
  if (specifier === '@gabi/catalog' || specifier.startsWith('@gabi/catalog/')) {
    return ALLOWED.has(specifier) || (late && LATE_ONLY.test(specifier)) ? null : '';
  }
  const unknownAlias =
    specifier.startsWith('@') &&
    !specifier.startsWith('@gabi/catalog/') &&
    !ALIASES.some(([prefix]) => specifier.startsWith(prefix)) &&
    !isPackage(specifier);
  return unknownAlias ? ' (alias desconhecido)' : null;
}

const requireFromWeb = createRequire(join(WEB, 'package.json'));

/**
 * Se `specifier` resolve como pacote do `node_modules` (`@astrojs/…`). Pacote só ESM, sem a
 * condição `require` no `exports`, não resolve pelo `require.resolve`: aí vale a pasta
 * `node_modules/<escopo>/<nome>` do site ou da raiz do repo (workspaces).
 */
function isPackage(specifier: string): boolean {
  try {
    requireFromWeb.resolve(specifier);
    return true;
  } catch {
    const [scope, name = ''] = specifier.split('/');
    return [WEB, join(WEB, '../..')].some(
      (dir) => name !== '' && existsSync(join(dir, 'node_modules', scope, name))
    );
  }
}

/** Os imports do `@gabi/catalog` fora da regra, como `src/lib/x.ts -> @gabi/catalog`. */
function catalogViolations(): string[] {
  const found: string[] = [];
  const seenEager = new Set<string>();
  const seenLate = new Set<string>();
  /** `late`: o caminho até aqui já passou por um `import()`. */
  const visit = (where: string, source: string, late: boolean) => {
    for (const { specifier, dynamic } of moduleImports(source, where)) {
      const isLate = late || dynamic;
      const problem = catalogProblem(specifier, isLate);
      if (problem !== null) {
        found.push(`${relative(WEB, where)} -> ${specifier}${problem}`);
        continue;
      }
      const next = resolveLocal(where, specifier);
      const seen = isLate ? seenLate : seenEager;
      if (next && !seen.has(next) && !seenEager.has(next)) {
        seen.add(next);
        visit(next, readFileSync(next, 'utf8'), isLate);
      }
    }
  };
  for (const astro of astroFiles(SRC)) {
    for (const script of clientScripts(readFileSync(astro, 'utf8'))) {
      visit(astro, script, false);
    }
  }
  return found;
}

describe('JS do cliente e o @gabi/catalog (#561)', () => {
  it('nenhum <script> de .astro usa o barrel nem /schemas, nem /fetch ou /ingest sem import()', () => {
    expect(catalogViolations()).toEqual([]);
  });

  it('o leitor de imports segue o AST: sem espaço, template, comentário e import { type }', () => {
    const source = [
      "import{z}from'zod';",
      "import type { A } from '@gabi/catalog';",
      "import { type B } from '@gabi/catalog';",
      "import {\n  c, // o 'c' de valor\n  type D,\n} from './c';",
      "export { e } from './e';",
      "export { type F } from './f';",
      "import './side-effect';",
      'void import(`../late`).then(() => undefined);',
    ].join('\n');
    expect(moduleImports(source)).toEqual([
      { specifier: 'zod', dynamic: false },
      { specifier: '@gabi/catalog', dynamic: false },
      { specifier: './c', dynamic: false },
      { specifier: './e', dynamic: false },
      { specifier: './side-effect', dynamic: false },
      { specifier: '../late', dynamic: true },
    ]);
  });

  it('import() com argumento que não é texto literal derruba o teste', () => {
    expect(() => moduleImports('const name = "./x";\nvoid import(name);')).toThrow(/literal/);
  });

  it('alias desconhecido: só o que não é alias do tsconfig nem pacote do node_modules', () => {
    expect(catalogProblem('@ui/Button/Button.astro', false)).toBeNull();
    expect(catalogProblem('@playwright/test', false)).toBeNull();
    expect(catalogProblem('@nope/defer-effect', false)).toBe(' (alias desconhecido)');
    expect(catalogProblem('@gabi/catalog/schemas', true)).toBe('');
    expect(catalogProblem('@gabi/catalog/schemas', false)).toBe('');
    expect(catalogProblem('@gabi/catalog', true)).toBe('');
    expect(catalogProblem('@gabi/catalog/fetch', true)).toBeNull();
    expect(catalogProblem('@gabi/catalog/fetch', false)).toBe('');
    expect(catalogProblem('@gabi/catalog/music-playlist', false)).toBeNull();
    expect(catalogProblem('@gabi/catalog/locale', false)).toBeNull();
    // Um subpath fora da lista é recusado, mesmo por `import()`.
    expect(catalogProblem('@gabi/catalog/db-client', true)).toBe('');
    expect(catalogProblem('@gabi/catalog/novo', false)).toBe('');
  });

  it('a lista de permitidos é a mesma do CLIENT_SUBPATHS do pacote', () => {
    const catalogTest = readFileSync(
      join(WEB, '../../packages/catalog/tests/client-subpaths.test.ts'),
      'utf8'
    );
    const listed = catalogTest.match(/const CLIENT_SUBPATHS = \[([^\]]*)\]/)?.[1] ?? '';
    const subpaths = [...listed.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(subpaths.length).toBeGreaterThan(0);
    expect([...CLIENT_SUBPATHS].sort()).toEqual([...subpaths].sort());
  });

  it('os aliases saem do tsconfig.json', () => {
    expect(ALIASES).toContainEqual(['@ui/', join(SRC, 'components/ui')]);
    expect(ALIASES).toContainEqual(['@lib/', join(SRC, 'lib')]);
  });
});
