import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Sem `additionalData` (#185): o SSR e os builds internos do storybook-astro sobem Vite sem o
// `vite.css` do astro.config, então cada folha SCSS que usa os tokens faz o `@use` explícito.

const webRoot = resolve(import.meta.dirname, '../..');
const stylesDir = resolve(webRoot, '../../packages/styles');
/** O `@use` no começo de uma linha: comentado não conta. */
const USE = /^\s*@use '@gabi\/styles' as \*;/m;

/** Variáveis de `_variables.scss` e `_typography.scss`, sem o `$`. */
const sharedVars = ['_variables.scss', '_typography.scss', '_type-tokens.scss'].flatMap((name) =>
  [...readFileSync(join(stylesDir, name), 'utf8').matchAll(/^\$([\w-]+)\s*:/gm)].map((m) => m[1])
);

/**
 * Mixins e funções de `packages/styles` (#362). Uma função sem o `@use` não quebra o build: o Sass
 * a deixa passar como função CSS desconhecida (`figma-u(126)`), e a medida some em silêncio.
 */
const sharedCallables = readdirSync(stylesDir)
  .filter((name) => name.endsWith('.scss'))
  .flatMap((name) =>
    [
      ...readFileSync(join(stylesDir, name), 'utf8').matchAll(/^@(?:mixin|function)\s+([\w-]+)/gm),
    ].map((m) => m[1])
  );

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

/** Cada trecho SCSS: o arquivo `.scss` inteiro, ou cada `<style lang="scss">` de um `.astro`. */
function scssChunks(path: string): string[] {
  const text = readFileSync(path, 'utf8');
  if (path.endsWith('.scss')) {
    return [text];
  }
  return [...text.matchAll(/<style\b[^>]*\blang=["']scss["'][^>]*>([\s\S]*?)<\/style>/g)].map(
    (m) => m[1]
  );
}

/** Usa um token compartilhado sem defini-lo no próprio trecho. */
function usesSharedVar(chunk: string): boolean {
  return sharedVars.some(
    (name) =>
      new RegExp(`\\$${name}(?![\\w-])`).test(chunk) &&
      !new RegExp(`^\\s*\\$${name}\\s*:`, 'm').test(chunk)
  );
}

/** Chama um mixin ou uma função compartilhada sem defini-la no próprio trecho. */
function usesSharedCallable(chunk: string): boolean {
  return sharedCallables.some(
    (name) =>
      new RegExp(`(?:@include\\s+${name}(?![\\w-])|(?<![\\w-])${name}\\()`).test(chunk) &&
      !new RegExp(`^\\s*@(?:mixin|function)\\s+${name}(?![\\w-])`, 'm').test(chunk)
  );
}

const files = [...walk(join(webRoot, 'src')), ...walk(join(webRoot, '.storybook'))].filter((p) =>
  /\.(scss|astro)$/.test(p)
);

describe('SCSS com @use explícito dos tokens (#185)', () => {
  it('lê os tokens compartilhados', () => {
    expect(sharedVars).toContain('font-body');
    expect(sharedVars).toContain('font-pixel');
    expect(sharedCallables).toContain('figma-frame');
    expect(sharedCallables).toContain('figma-u');
  });

  it('toda folha que usa um token faz o @use de @gabi/styles', () => {
    const missing = files.flatMap((path) =>
      scssChunks(path)
        .filter((chunk) => (usesSharedVar(chunk) || usesSharedCallable(chunk)) && !USE.test(chunk))
        .map(() => relative(webRoot, path))
    );
    expect(missing).toEqual([]);
    // Guarda do próprio teste: a varredura acha as folhas que usam tokens.
    expect(files.filter((path) => scssChunks(path).some(usesSharedVar)).length).toBeGreaterThan(20);
  });

  it('o site e o Storybook não voltam a depender do additionalData', () => {
    for (const config of ['astro.config.mjs', '.storybook/main.ts']) {
      expect(readFileSync(join(webRoot, config), 'utf8'), config).not.toMatch(/additionalData\s*:/);
    }
  });
});
