import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * Interceptação de leitura nos E2E do admin só no GET (#651). Uma rota que responde 200 a
 * qualquer método esconderia uma escrita futura numa URL parecida: o teste passaria sem o
 * servidor ver o pedido.
 *
 * Toda `page.route` com padrão literal de leitura passa o handler por `getOnly(...)`, usa
 * `fulfillTinyImage` ou uma constante do próprio arquivo declarada `= getOnly(` (com ou sem
 * tipo). Os dois nomes vêm de `./fixtures/read-route` (ou `./read-route` dentro de
 * `fixtures/`), e nenhuma spec declara uma versão local deles. Padrão de leitura é:
 * - mídia: extensão de mídia ou um prefixo de mídia do R2 (`hover/`, `archive/`…);
 * - documento do R2: `catalogs/` fora da `/api/`;
 * - API só de leitura (`READ_APIS`, as Functions que só exportam `onRequestGet`).
 * API que mistura leitura e escrita na mesma URL (`MIXED_APIS`) aceita também o handler que
 * filtra o método no corpo (`.method()`), que é como as specs simulam a escrita.
 *
 * Fora do alcance: as outras rotas da `/api/` (quem simula escrita responde a qualquer método
 * de propósito) e padrão passado por variável (o texto não diz o que ele casa). `.route(` em
 * comentário (linha que começa com `//` ou `*`, ou depois de um `//`) é ignorada.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const E2E_DIR = join(ROOT, 'apps', 'admin', 'tests', 'e2e');
const FUNCTIONS_DIR = join(ROOT, 'apps', 'admin', 'functions');

/** Prefixos de mídia do R2: os de `MEDIA_PREFIXES` em `packages/catalog/src/db-paths.ts`. */
export const MEDIA_PREFIXES = [
  'archive',
  'branding',
  'colagens',
  'hover',
  'music',
  'showcase',
  'trabalhos',
  'videos',
];
/** APIs do admin que só respondem ao GET: interceptá-las é sempre leitura. */
export const READ_APIS = ['api/metrics-link', 'api/media/orphans'];
/** APIs com GET e escrita na mesma URL: getOnly ou `.method()` no corpo do handler. */
export const MIXED_APIS = ['api/config/site'];

/** String entre aspas simples/duplas ou regex literal (com classes `[...]` que podem ter `/`). */
const LITERAL = [
  String.raw`'(?:[^'\\\n]|\\.)*'`,
  String.raw`"(?:[^"\\\n]|\\.)*"`,
  String.raw`\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*`,
].join('|');
/** 1º argumento: literal (grupo 1) ou variável (grupo 2). */
const PATTERN_ARG = String.raw`(?:(${LITERAL})|([A-Za-z_$][\w$]*))`;
/** 2º argumento: arrow (`(`/`async`) ou nome (grupo 3), e `(` se o nome é chamado (grupo 4). */
const HANDLER_ARG = String.raw`(\(|async\b|[A-Za-z_$][\w$]*)(\()?`;
const ROUTE_CALL = new RegExp(String.raw`\.route\(\s*${PATTERN_ARG}\s*,\s*${HANDLER_ARG}`, 'g');
const MEDIA_EXTENSION = /\b(avif|webp|jpe?g|png|gif|svg|mp3|mp4|webm|mov|json)\b/;
const MEDIA_PREFIX = new RegExp(`(?:^|[/*'"])(?:${MEDIA_PREFIXES.join('|')})/`);
const HELPERS = ['getOnly', 'fulfillTinyImage'];

/** Tipo do padrão literal: `read`, `mixed` (API com GET e escrita) ou `null` (fora do alcance). */
export function readKind(literal) {
  const plain = literal.replaceAll('\\', '');
  if (READ_APIS.some((api) => plain.includes(api))) {
    return 'read';
  }
  if (MIXED_APIS.some((api) => plain.includes(api))) {
    return 'mixed';
  }
  if (plain.includes('api/')) {
    return null;
  }
  const read =
    plain.includes('catalogs/') || MEDIA_EXTENSION.test(plain) || MEDIA_PREFIX.test(plain);
  return read ? 'read' : null;
}

/** O índice cai num comentário: linha de `//` ou de bloco (`*`), ou depois de um `//`. */
function inComment(text, index) {
  const lineStart = text.lastIndexOf('\n', index - 1) + 1;
  const before = text.slice(lineStart, index);
  return /^\s*(\/\/|\/?\*)/.test(before) || /(^|\s)\/\//.test(before);
}

/** Índice da aspa que fecha a string aberta em `open` (pula os escapes). */
function stringEnd(text, open) {
  let i = open + 1;
  while (i < text.length && text[i] !== text[open]) {
    i += text[i] === '\\' ? 2 : 1;
  }
  return i;
}

/** Índice do `)` que fecha o `(` em `open`, pulando strings e template literals. */
function closingParen(text, open) {
  const delta = { '(': 1, ')': -1 };
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if ('\'"`'.includes(text[i])) {
      i = stringEnd(text, i);
      continue;
    }
    depth += delta[text[i]] ?? 0;
    if (depth === 0) {
      return i;
    }
  }
  return text.length;
}

/** Nomes importados de `./fixtures/read-route` (ou `./read-route`, dentro de `fixtures/`). */
function readRouteImports(text) {
  const imports = /import\s*\{([^}]*)\}\s*from\s*'\.\/(?:fixtures\/)?read-route'/g;
  return new Set(
    [...text.matchAll(imports)].flatMap(([, list]) =>
      list.split(',').map((name) => name.trim().replace(/^type\s+/, ''))
    )
  );
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** `getOnly`/`fulfillTinyImage` declarados na própria spec, fora de comentário. */
function localHelpers(text) {
  const declaration = new RegExp(
    String.raw`\b(?:const|let|var|function)\s+(${HELPERS.join('|')})\b`,
    'g'
  );
  return [...text.matchAll(declaration)]
    .filter((match) => !inComment(text, match.index))
    .map(
      (match) => `${lineOf(text, match.index)}: ${match[1]} local (use o de fixtures/read-route)`
    );
}

/** `.route(` fora de comentário que o `ROUTE_CALL` não reconheceu, uma linha por chamada. */
function unrecognizedRoutes(text, found) {
  const recognized = new Set(found.map((match) => match.index));
  return [...text.matchAll(/\.route\(/g)]
    .map((match) => match.index)
    .filter((index) => !inComment(text, index) && !recognized.has(index))
    .map(
      (index) => `${lineOf(text, index)}: .route( com padrão ou handler fora do formato da guarda`
    );
}

/** O problema da rota reconhecida, ou `null` se ela não é de leitura ou filtra o GET. */
function routeProblem(text, match, imported) {
  const [, literal, , handler, call] = match;
  const kind = literal ? readKind(literal) : null;
  if (!kind) {
    return null;
  }
  const alias =
    !call &&
    /^[A-Za-z_$]/.test(handler) &&
    new RegExp(String.raw`\bconst ${handler}\b(?::[^;\n]*?)?\s*=\s*getOnly\(`).test(text);
  const helper = alias ? 'getOnly' : handler;
  const filtered =
    (handler === 'getOnly' && call) || (handler === 'fulfillTinyImage' && !call) || alias;
  const line = lineOf(text, match.index);
  if (filtered) {
    return imported.has(helper) ? null : `${line}: ${helper} sem import de ./fixtures/read-route`;
  }
  const open = match.index + '.route'.length;
  const filtersInBody = text.slice(open, closingParen(text, open)).includes('.method()');
  return kind === 'mixed' && filtersInBody ? null : `${line}: ${literal}`;
}

/**
 * Rotas de leitura sem filtro de método, como `linha: problema`. Também acusa cada `.route(`
 * que a guarda não sabe ler, para um formato novo não passar em silêncio, e a spec que declara
 * a própria `getOnly`/`fulfillTinyImage` ou usa uma delas sem importar da fixture.
 */
export function unfilteredReadRoutes(text) {
  const imported = readRouteImports(text);
  const found = [...text.matchAll(ROUTE_CALL)].filter((match) => !inComment(text, match.index));
  return [
    ...localHelpers(text),
    ...unrecognizedRoutes(text, found),
    ...found.map((match) => routeProblem(text, match, imported)).filter(Boolean),
  ].sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
}

function e2eFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return e2eFiles(path);
    }
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

/** `onRequest*` exportados pela Function da API (`api/x` → `functions/api/x.ts`). */
function exportedHandlers(api) {
  const text = readFileSync(join(FUNCTIONS_DIR, `${api}.ts`), 'utf8');
  return [...text.matchAll(/export\s+(?:async\s+)?function\s+(onRequest\w*)/g)].map((m) => m[1]);
}

describe('E2E do admin: interceptação de leitura só no GET (#651)', () => {
  it('as listas batem com o catálogo e com as Functions do admin', () => {
    const dbPaths = readFileSync(join(ROOT, 'packages/catalog/src/db-paths.ts'), 'utf8');
    const block = dbPaths.match(/MEDIA_PREFIXES = \[([^\]]*)\]/)?.[1] ?? '';
    assert.deepEqual(
      [...block.matchAll(/'([\w-]+)\/'/g)].map((m) => m[1]),
      MEDIA_PREFIXES
    );
    for (const api of READ_APIS) {
      assert.deepEqual(exportedHandlers(api), ['onRequestGet'], api);
    }
    for (const api of MIXED_APIS) {
      const handlers = exportedHandlers(api);
      assert.ok(handlers.includes('onRequestGet') && handlers.length > 1, api);
    }
  });

  it('classifica os padrões', () => {
    const cases = {
      '//hover/[^/?#]+.(avif|webp|jpg|png)(?.*)?$/': 'read',
      "'**/hover/**'": 'read',
      "'**/archive/*'": 'read',
      "'**/catalogs/showcase/langart.json*'": 'read',
      "'**/catalogs/*.manifest.json'": 'read',
      "'**/music/*.mp3'": 'read',
      "'**/api/metrics-link'": 'read',
      "'**/api/media/orphans'": 'read',
      "'**/api/config/site'": 'mixed',
      "'**/api/catalogs/*'": null,
      "'**/api/showcase/*'": null,
      "'**/api/media/upload'": null,
      "'**/api/media?key=*'": null,
      "'**/admin/branding'": null,
    };
    for (const [literal, kind] of Object.entries(cases)) {
      assert.equal(readKind(literal), kind, literal);
    }
  });

  it('reprova leitura sem getOnly e aceita os formatos filtrados', () => {
    const sample = [
      "import { fulfillTinyImage, getOnly } from './fixtures/read-route';",
      "await page.route('**/catalogs/showcase/a.json*', (route) => route.fulfill(ok));",
      String.raw`await page.route(/\/hover\/[^/?#]+\.png$/, fulfillTinyImage);`,
      "await page.route('**/music/*.mp3', getOnly((route) => route.fulfill(ok)));",
      "await page.route('**/api/catalogs/*', async (route) => route.fulfill(ok));",
      'const serve = getOnly((route) => route.fulfill(ok));',
      "await page.route('**/catalogs/*.manifest.json', serve);",
      "await page.route('**/catalogs/x.json', other);",
      'await page.route(pattern, async (route) => route.fulfill(ok));',
      'const typed: (route: Route) => Promise<void> = getOnly((route) => route.fulfill(ok));',
      "await page.route('**/hover/**', typed);",
      "await page.route('**/api/metrics-link', (route) => route.fulfill(ok));",
      "await page.route('**/api/config/site', (route) => route.fulfill(ok));",
      "await page.route('**/api/config/site', (route) =>",
      "  route.request().method() === 'PUT' ? route.fulfill(ok) : route.fulfill(site)",
      ');',
      "// await page.route('**/catalogs/y.json', (route) => route.fulfill(ok));",
      " * page.route('**/catalogs/z.json', (route) => route.fulfill(ok))",
      'await page.route(`**/x.png`, getOnly(f));',
    ].join('\n');
    assert.deepEqual(unfilteredReadRoutes(sample), [
      "2: '**/catalogs/showcase/a.json*'",
      "8: '**/catalogs/x.json'",
      "12: '**/api/metrics-link'",
      "13: '**/api/config/site'",
      '19: .route( com padrão ou handler fora do formato da guarda',
    ]);
  });

  it('reprova getOnly e fulfillTinyImage locais ou sem import da fixture', () => {
    const local = [
      "import { expect, test } from '@playwright/test';",
      'const fulfillTinyImage = (route) => route.fulfill({ body: PNG });',
      'function getOnly(handler) { return handler; }',
      "await page.route('**/hover/**', fulfillTinyImage);",
      "await page.route('**/catalogs/a.json', getOnly((route) => route.fulfill(ok)));",
    ].join('\n');
    assert.deepEqual(unfilteredReadRoutes(local), [
      '2: fulfillTinyImage local (use o de fixtures/read-route)',
      '3: getOnly local (use o de fixtures/read-route)',
      '4: fulfillTinyImage sem import de ./fixtures/read-route',
      '5: getOnly sem import de ./fixtures/read-route',
    ]);
    const otherSource = [
      "import { getOnly } from './helpers';",
      "await page.route('**/catalogs/a.json', getOnly((route) => route.fulfill(ok)));",
    ].join('\n');
    assert.deepEqual(unfilteredReadRoutes(otherSource), [
      '2: getOnly sem import de ./fixtures/read-route',
    ]);
  });

  it('nenhuma spec do admin intercepta leitura sem filtrar o GET', () => {
    // A fixture que define `getOnly` e `fulfillTinyImage` fica fora: ela é a fonte deles.
    const DEFINITION = join(E2E_DIR, 'fixtures', 'read-route.ts');
    const files = e2eFiles(E2E_DIR).filter((path) => path !== DEFINITION);
    assert.equal(files.length, e2eFiles(E2E_DIR).length - 1, 'fixtures/read-route.ts sumiu');
    const reads = files.flatMap((path) =>
      [...readFileSync(path, 'utf8').matchAll(ROUTE_CALL)].filter(
        ([, literal]) => literal && readKind(literal)
      )
    );
    // Sanidade: a varredura acha as rotas de leitura de hoje (mídia, catalogs/, APIs, fixture).
    assert.ok(reads.length >= 25, `só ${reads.length} rotas de leitura achadas`);
    const offenders = files.flatMap((path) =>
      unfilteredReadRoutes(readFileSync(path, 'utf8')).map(
        (problem) => `${relative(ROOT, path)}:${problem}`
      )
    );
    assert.deepEqual(offenders, []);
  });
});
