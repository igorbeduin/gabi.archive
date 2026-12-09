import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

/**
 * Subpaths que o JS do cliente do site pode importar (#561, AGENTS.md): nenhum import de valor
 * deles (estático ou `import()`) chega ao zod nem ao barrel (`index.ts`). Imports só de tipo somem
 * no build e não contam. `/schemas` leva zod; `/fetch` e `/ingest` levam Node.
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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXPORTS: Record<string, string> = JSON.parse(
  readFileSync(join(ROOT, 'package.json'), 'utf8')
).exports;
const INDEX = join(ROOT, 'src/index.ts');

interface ModuleImport {
  specifier: string;
  dynamic: boolean;
}

// O mesmo leitor está em `apps/web/tests/unit/client-catalog-imports.test.ts`: os dois testes não
// importam um do outro (pacotes diferentes). A diferença no `import { type A }` é proposital e vem
// do tsconfig de cada pacote: o do catalog não liga `verbatimModuleSyntax`, e o import com todos os
// nomes `type` some no build; o do site (`astro/tsconfigs/strict`) liga, e lá ele conta.
/** `import { type A, type B }` e `export { type A }`: todos os nomes são `type`. */
function allTypes(elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>): boolean {
  return elements.length > 0 && elements.every((element) => element.isTypeOnly);
}

/** O especificador de um import ou reexport de valor; `null` se só leva tipos ou não é um. */
function staticSpecifier(node: ts.Node): string | null {
  if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
    const clause = node.importClause;
    const bindings = clause?.namedBindings;
    const namedTypesOnly =
      clause?.name === undefined &&
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      allTypes(bindings.elements);
    return clause?.isTypeOnly || namedTypesOnly ? null : node.moduleSpecifier.text;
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
 * `import { type A }` com todos os nomes `type` somem no build e ficam de fora. Um `import()` cujo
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

function resolveRelative(from: string, specifier: string): string {
  const base = resolve(dirname(from), specifier);
  const file = [base, `${base}.ts`, join(base, 'index.ts')].find(
    (candidate) => existsSync(candidate) && candidate.endsWith('.ts')
  );
  if (!file) {
    throw new Error(`${from}: não achei ${specifier}`);
  }
  return file;
}

/** O que os imports estáticos de `entry` alcançam e não pode ir ao cliente, como `a.ts -> zod`. */
function forbiddenReach(entry: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const visit = (file: string, trail: string[]) => {
    if (seen.has(file)) {
      return;
    }
    seen.add(file);
    for (const { specifier } of moduleImports(readFileSync(file, 'utf8'), file)) {
      const at = [...trail, file.slice(ROOT.length + 1)];
      if (!specifier.startsWith('.')) {
        found.push(`${at.join(' -> ')} -> ${specifier}`);
        continue;
      }
      const next = resolveRelative(file, specifier);
      if (next === INDEX) {
        found.push(`${at.join(' -> ')} -> src/index.ts`);
        continue;
      }
      visit(next, at);
    }
  };
  visit(entry, []);
  return found;
}

describe('subpaths do cliente sem zod nem barrel (#561)', () => {
  it('a lista de subpaths do cliente está no exports', () => {
    for (const subpath of CLIENT_SUBPATHS) {
      expect(EXPORTS[subpath], subpath).toBeTypeOf('string');
    }
  });

  it.each(CLIENT_SUBPATHS)('%s não alcança zod, pacote externo nem o index.ts', (subpath) => {
    expect(forbiddenReach(join(ROOT, EXPORTS[subpath]))).toEqual([]);
  });

  it('o leitor de imports segue o AST: sem espaço, template, comentário e import { type }', () => {
    const source = [
      "import{z}from'zod';",
      "import type { A } from './a.ts';",
      "import { type B, type C } from './only-types';",
      "import {\n  b, // o 'b' de valor\n  type C,\n} from './b.ts';",
      "export { d } from './d';",
      "export type { E } from './e';",
      "export { type F } from './f';",
      "import './side-effect';",
      'void import(`./x`);',
    ].join('\n');
    expect(moduleImports(source)).toEqual([
      { specifier: 'zod', dynamic: false },
      { specifier: './b.ts', dynamic: false },
      { specifier: './d', dynamic: false },
      { specifier: './side-effect', dynamic: false },
      { specifier: './x', dynamic: true },
    ]);
  });

  it('import() com argumento que não é texto literal derruba o teste', () => {
    expect(() => moduleImports('const name = "./x";\nvoid import(name);')).toThrow(/literal/);
    expect(() => moduleImports("void import('./' + name);")).toThrow(/literal/);
  });
});
