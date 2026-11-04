import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { onRequest } from '../../functions/_middleware';

/**
 * Invariante 1 da #182 (#232): o admin só abre com o Access. Toda Pages
 * Function do admin fica sob o `_middleware.ts` da raiz de `functions/`, que
 * valida o JWT do Access. Nenhum outro `_middleware` pode substituir essa
 * validação sem encadeá-la, e nenhum `_worker.js` pode pular as Functions.
 */

const ADMIN_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FUNCTIONS_DIR = join(ADMIN_DIR, 'functions');
const PUBLIC_DIR = join(ADMIN_DIR, 'public');

const ROOT_MIDDLEWARE = '_middleware.ts';
const MIDDLEWARE_NAME = /(^|\/)_middleware\.[cm]?[jt]s$/;
const CALLS_GATE = /\bdenyIfAccessJwtInvalid\s*\(/;
const CHAINS_ROOT = /from\s+['"](\.\.\/)+_middleware['"]/;

/** Caminhos relativos a `functions/` (com `/`) → conteúdo. */
type FunctionsTree = Map<string, string>;

function readTree(dir: string): FunctionsTree {
  const tree: FunctionsTree = new Map();
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else {
        tree.set(relative(dir, path).split(sep).join('/'), readFileSync(path, 'utf8'));
      }
    }
  };
  walk(dir);
  return tree;
}

/** O middleware da raiz tem de valer para todo método e validar antes do `next()`. */
function rootMiddlewareEscapes(root: string | undefined): string[] {
  if (root === undefined) {
    return [`${ROOT_MIDDLEWARE}: middleware da raiz ausente`];
  }
  const escapes: string[] = [];
  if (!/export\s+(async\s+)?function\s+onRequest\s*\(/.test(root)) {
    escapes.push(`${ROOT_MIDDLEWARE}: não exporta onRequest (vale para todos os métodos)`);
  }
  const gate = root.search(CALLS_GATE);
  const next = root.search(/context\.next\s*\(/);
  if (gate < 0) {
    escapes.push(`${ROOT_MIDDLEWARE}: não chama denyIfAccessJwtInvalid`);
  } else if (next >= 0 && next < gate) {
    escapes.push(`${ROOT_MIDDLEWARE}: chama context.next() antes do Access`);
  }
  return escapes;
}

/** `_middleware` em subpasta só vale se encadeia a raiz ou chama o gate. */
function nestedMiddlewareEscapes(tree: FunctionsTree): string[] {
  return [...tree]
    .filter(([path]) => path !== ROOT_MIDDLEWARE && MIDDLEWARE_NAME.test(path))
    .filter(([, source]) => !CALLS_GATE.test(source) && !CHAINS_ROOT.test(source))
    .map(([path]) => `${path}: _middleware em subpasta sem encadear o Access da raiz`);
}

/** Lista o que deixa uma rota do admin fora da validação do Access. */
function findAccessEscapes(tree: FunctionsTree, publicFiles: string[] = []): string[] {
  const workers = publicFiles
    .filter((file) => /^_worker\.[cm]?js$|^_worker\.js\//.test(file))
    .map((file) => `public/${file}: _worker.js substitui as Functions e o middleware`);
  return [
    ...rootMiddlewareEscapes(tree.get(ROOT_MIDDLEWARE)),
    ...nestedMiddlewareEscapes(tree),
    ...workers,
  ];
}

function listPublic(): string[] {
  return existsSync(PUBLIC_DIR) ? [...readTree(PUBLIC_DIR).keys()] : [];
}

describe('cobertura do middleware do Access (#232)', () => {
  it('nenhuma Function do admin escapa do middleware da raiz', () => {
    const tree = readTree(FUNCTIONS_DIR);
    expect(tree.has(ROOT_MIDDLEWARE)).toBe(true);
    expect([...tree.keys()].some((path) => path.startsWith('api/'))).toBe(true);
    expect(findAccessEscapes(tree, listPublic())).toEqual([]);
  });

  describe('reprova uma rota fora da cobertura (fixtures)', () => {
    const root = readFileSync(join(FUNCTIONS_DIR, ROOT_MIDDLEWARE), 'utf8');
    const route = 'export async function onRequestGet() { return new Response("ok"); }';

    it('_middleware em subpasta que não valida o Access', () => {
      const tree: FunctionsTree = new Map([
        [ROOT_MIDDLEWARE, root],
        ['api/open/_middleware.ts', 'export const onRequest = (ctx) => ctx.next();'],
        ['api/open/leak.ts', route],
      ]);
      expect(findAccessEscapes(tree)).toEqual([
        'api/open/_middleware.ts: _middleware em subpasta sem encadear o Access da raiz',
      ]);
    });

    it('aceita _middleware em subpasta que encadeia a raiz ou chama o gate', () => {
      const tree: FunctionsTree = new Map([
        [ROOT_MIDDLEWARE, root],
        [
          'api/a/_middleware.ts',
          "import { onRequest as access } from '../../_middleware';\nexport const onRequest = [access];",
        ],
        [
          'api/b/_middleware.js',
          "import { denyIfAccessJwtInvalid } from '../../lib/access-gate';\nexport async function onRequest(c) { return (await denyIfAccessJwtInvalid(c.request, c.env)) ?? c.next(); }",
        ],
      ]);
      expect(findAccessEscapes(tree)).toEqual([]);
    });

    it('sem o middleware da raiz, toda rota fica aberta', () => {
      const tree: FunctionsTree = new Map([['api/media.ts', route]]);
      expect(findAccessEscapes(tree)).toEqual([`${ROOT_MIDDLEWARE}: middleware da raiz ausente`]);
    });

    it('middleware da raiz só para um método, sem o gate ou com next() antes dele', () => {
      const onlyGet = root.replace(/function\s+onRequest\s*\(/, 'function onRequestGet(');
      expect(findAccessEscapes(new Map([[ROOT_MIDDLEWARE, onlyGet]]))).toEqual([
        `${ROOT_MIDDLEWARE}: não exporta onRequest (vale para todos os métodos)`,
      ]);
      const noGate = 'export async function onRequest(context) { return context.next(); }';
      expect(findAccessEscapes(new Map([[ROOT_MIDDLEWARE, noGate]]))).toEqual([
        `${ROOT_MIDDLEWARE}: não chama denyIfAccessJwtInvalid`,
      ]);
      const nextFirst =
        'export async function onRequest(context) { const r = await context.next(); await denyIfAccessJwtInvalid(context.request, context.env); return r; }';
      expect(findAccessEscapes(new Map([[ROOT_MIDDLEWARE, nextFirst]]))).toEqual([
        `${ROOT_MIDDLEWARE}: chama context.next() antes do Access`,
      ]);
    });

    it('_worker.js no public/ pula as Functions', () => {
      const tree: FunctionsTree = new Map([[ROOT_MIDDLEWARE, root]]);
      expect(findAccessEscapes(tree, ['_worker.js', 'favicon.svg'])).toEqual([
        'public/_worker.js: _worker.js substitui as Functions e o middleware',
      ]);
    });
  });

  it('o middleware da raiz nega sem JWT antes de chegar à rota', async () => {
    let reached = false;
    const response = await onRequest({
      request: new Request('https://gabi-archive-admin.pages.dev/api/media', { method: 'DELETE' }),
      next: async () => {
        reached = true;
        return new Response('rota');
      },
      env: { REQUIRE_CF_ACCESS: '1', CF_ACCESS_TEAM_DOMAIN: 'x', CF_ACCESS_AUD: 'y' },
    });
    expect(response.status).toBe(401);
    expect(reached).toBe(false);
  });
});
