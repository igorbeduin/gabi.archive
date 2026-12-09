/**
 * Aliases do Vite para o `@gabi/catalog` (#561), usados pelo `astro.config.mjs`: o pacote e cada
 * subpath do `exports` dele apontam para o fonte. Os subpaths de módulo folha deixam o barrel e o
 * zod fora do JS do cliente.
 *
 * Regex exata (`^…$`): um alias de texto `@gabi/catalog` casaria o prefixo de todos os subpaths.
 * O mapa vem de um arquivo do repo, mas vira regex e caminho no build; por isso o config falha
 * (em vez de seguir) com um subpath fora de `/^\.(\/[a-z-]+)*$/` (nada a escapar na regex), um
 * valor que não é texto (export condicional ou com `*`) ou um destino fora de `src/` do pacote.
 * O destino é comparado pelo caminho real (`realpathSync`): um symlink em `src/` que aponte para
 * fora também derruba, e um arquivo que não existe também.
 */
import { realpathSync } from 'node:fs';
import path from 'node:path';

export interface CatalogAlias {
  find: RegExp;
  replacement: string;
}

const SUBPATH = /^\.(\/[a-z-]+)*$/;

export function catalogAliases(exports: unknown, catalogDir: string): CatalogAlias[] {
  if (typeof exports !== 'object' || exports === null || Array.isArray(exports)) {
    throw new Error('@gabi/catalog: o "exports" do package.json precisa ser um objeto');
  }
  const src = realpathSync(path.resolve(catalogDir, 'src'));
  return Object.entries(exports).map(([subpath, file]) => {
    if (!SUBPATH.test(subpath)) {
      throw new Error(`@gabi/catalog: subpath "${subpath}" fora de ${SUBPATH}`);
    }
    if (typeof file !== 'string') {
      throw new Error(`@gabi/catalog: o export "${subpath}" precisa apontar para um arquivo só`);
    }
    const replacement = path.resolve(catalogDir, file);
    if (!realTarget(replacement, subpath).startsWith(`${src}${path.sep}`)) {
      throw new Error(`@gabi/catalog: o export "${subpath}" sai de packages/catalog/src`);
    }
    return { find: new RegExp(`^@gabi/catalog${subpath.slice(1)}$`), replacement };
  });
}

function realTarget(file: string, subpath: string): string {
  try {
    return realpathSync(file);
  } catch {
    throw new Error(`@gabi/catalog: o export "${subpath}" aponta para um arquivo que não existe`);
  }
}
