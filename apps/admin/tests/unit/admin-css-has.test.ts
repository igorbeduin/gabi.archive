import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { transform } from 'lightningcss';
import { compileString } from 'sass';
import { describe, expect, it } from 'vitest';

/**
 * #466 — navegador sem `:has()` descarta a lista de seletores inteira em que ele aparece. Se o
 * `label:has(> .visually-hidden:focus-visible)` entrasse na lista do `:focus-visible` global (#378),
 * esse navegador ficaria sem foco visível no admin todo. Compila a folha de entrada do admin
 * como o build (Sass com o `additionalData` do `astro.config.mjs`, minificado pelo Lightning CSS,
 * o minificador de CSS do Vite) e confere que nenhuma regra mistura `:has()` com seletor sem ele:
 * o minificador funde regras vizinhas com as mesmas declarações. Sem `targets`, o Lightning CSS
 * funde o máximo, então o build real (com `targets`) nunca funde mais que isto.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const stylesDir = path.resolve(here, '../../src/styles');
const sharedStyles = path.resolve(here, '../../../../packages/styles');
const entry = path.join(stylesDir, 'dashboard.scss');

/** O mesmo `additionalData` do `apps/admin/astro.config.mjs`. */
const additionalData = `@use "${path.join(sharedStyles, '_variables.scss')}" as *; @use "${path.join(stylesDir, '_typography.scss')}" as *;`;

const css = compileString(`${additionalData}\n${readFileSync(entry, 'utf8')}`, {
  url: pathToFileURL(entry),
}).css;
const minified = transform({
  filename: 'dashboard.css',
  code: Buffer.from(css),
  minify: true,
}).code.toString();

/** Listas de seletores das regras de estilo do CSS minificado (prelúdios `@` ficam de fora). */
const selectorLists = [...minified.matchAll(/(?:^|[{};])([^{};@]+)\{/g)].map((match) =>
  match[1].trim()
);

/** Separa uma lista nas vírgulas de fora de parênteses. */
function splitList(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(') {
      depth++;
    } else if (list[i] === ')') {
      depth--;
    } else if (list[i] === ',' && depth === 0) {
      parts.push(list.slice(start, i));
      start = i + 1;
    }
  }
  return [...parts, list.slice(start)].map((part) => part.trim());
}

describe('`:has()` em regra própria no CSS do admin (#466)', () => {
  it('o foco global e o do rótulo do campo oculto são regras separadas no CSS minificado', () => {
    expect(selectorLists).toContain(':focus-visible');
    expect(selectorLists).toContain('label:has(>.visually-hidden:focus-visible)');
  });

  it('nenhuma lista de seletores mistura `:has()` com seletor sem ele', () => {
    const mixed = selectorLists.filter((list) => {
      const parts = splitList(list);
      return (
        parts.some((part) => part.includes(':has(')) && parts.some((p) => !p.includes(':has('))
      );
    });
    expect(mixed).toEqual([]);
  });
});
