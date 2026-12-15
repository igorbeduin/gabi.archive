import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { catalogAliases } from '../../src/lib/catalog-aliases';

/**
 * Aliases do `@gabi/catalog` no Vite (#561): regex exata e destino real só em
 * `packages/catalog/src`. Um pacote de mentira numa pasta temporária, com `src/`, uma pasta vizinha
 * `src-evil/` e um symlink de `src/` para fora.
 */
const DIR = mkdtempSync(path.join(tmpdir(), 'catalog-aliases-'));
mkdirSync(path.join(DIR, 'src'));
mkdirSync(path.join(DIR, 'src-evil'));
mkdirSync(path.join(DIR, 'scripts'));
for (const file of ['src/index.ts', 'src/locale.ts', 'src-evil/x.ts', 'scripts/push.ts']) {
  writeFileSync(path.join(DIR, file), 'export {};\n');
}
symlinkSync(path.join(DIR, 'scripts/push.ts'), path.join(DIR, 'src/link.ts'));

afterAll(() => {
  rmSync(DIR, { recursive: true, force: true });
});

describe('catalogAliases', () => {
  it('casa o pacote e cada subpath por inteiro, apontando para o fonte', () => {
    const aliases = catalogAliases({ '.': './src/index.ts', './locale': './src/locale.ts' }, DIR);
    expect(aliases.map((a) => a.replacement)).toEqual([
      path.join(DIR, 'src/index.ts'),
      path.join(DIR, 'src/locale.ts'),
    ]);
    const [barrel, locale] = aliases;
    expect(barrel.find.test('@gabi/catalog')).toBe(true);
    expect(barrel.find.test('@gabi/catalog/locale')).toBe(false);
    expect(locale.find.test('@gabi/catalog/locale')).toBe(true);
    expect(locale.find.test('@gabi/catalog/locale-schemas')).toBe(false);
  });

  it('o exports de verdade do pacote passa', () => {
    const real = path.resolve(__dirname, '../../../../packages/catalog');
    const { exports } = JSON.parse(readFileSync(path.join(real, 'package.json'), 'utf8'));
    expect(catalogAliases(exports, real).length).toBe(Object.keys(exports).length);
  });

  const OUT_OF_SRC = /sai de packages\/catalog\/src/;

  it.each([
    ['subpath com curinga', { './*': './src/*.ts' }, /subpath "\.\/\*" fora de/],
    [
      'subpath com caractere de regex',
      { './a.b': './src/locale.ts' },
      /subpath "\.\/a\.b" fora de/,
    ],
    ['export condicional', { './locale': { import: './src/locale.ts' } }, /um arquivo só/],
    ['destino fora de src', { './x': './scripts/push.ts' }, OUT_OF_SRC],
    ['destino com prefixo src', { './x': './src-evil/x.ts' }, OUT_OF_SRC],
    ['destino que sobe da pasta com ..', { './x': './src/../scripts/push.ts' }, OUT_OF_SRC],
    ['symlink em src para fora', { './x': './src/link.ts' }, OUT_OF_SRC],
    ['arquivo que não existe', { './x': './src/nada.ts' }, /arquivo que não existe/],
    ['exports que não é objeto', './src/index.ts', /precisa ser um objeto/],
  ])('derruba o config: %s', (_name, exports, message) => {
    expect(() => catalogAliases(exports, DIR)).toThrow(message);
  });
});

/**
 * O `paths` do tsconfig do site e o `exports` do pacote são o mesmo mapa (#793): o typecheck aceita
 * exatamente os subpaths que o Vite resolve (`catalogAliases`). Um curinga (`@gabi/catalog/*`)
 * deixava o `./ingest`, em `src/ingest/index.ts`, fora do typecheck, e aceitava subpath que o
 * build não acha.
 */
describe('paths do @gabi/catalog no tsconfig do site', () => {
  const web = path.resolve(__dirname, '../..');
  const catalog = path.resolve(web, '../../packages/catalog');

  it('tem uma entrada por export, para o mesmo arquivo, e nenhuma a mais', () => {
    const { exports } = JSON.parse(readFileSync(path.join(catalog, 'package.json'), 'utf8'));
    const tsconfig = JSON.parse(readFileSync(path.join(web, 'tsconfig.json'), 'utf8'));
    const fromTsconfig = Object.fromEntries(
      Object.entries(tsconfig.compilerOptions.paths as Record<string, string[]>)
        .filter(([alias]) => alias === '@gabi/catalog' || alias.startsWith('@gabi/catalog/'))
        .map(([alias, targets]) => [alias, targets.map((target) => path.resolve(web, target))])
    );
    const fromExports = Object.fromEntries(
      Object.entries(exports as Record<string, string>).map(([subpath, file]) => [
        `@gabi/catalog${subpath.slice(1)}`,
        [path.resolve(catalog, file)],
      ])
    );
    expect(fromTsconfig).toEqual(fromExports);
  });
});
