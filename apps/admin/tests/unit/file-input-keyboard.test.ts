import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #466 — guarda do teclado nos envios de arquivo do admin. Um `<input type="file">` em
 * `display: none` (ou com o atributo `hidden`) sai da ordem de tabulação, e o botão de envio fica
 * só para o mouse. O padrão é o campo visível dentro do rótulo ou, quando o rótulo é o botão, o
 * campo com `.visually-hidden`, que continua focável. Lê a marcação dos `.astro` e `.ts` de `src/`
 * e as regras de todas as folhas e `<style>` do admin.
 */

const adminSrc = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src');

const sources = readdirSync(adminSrc, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.(astro|ts|scss)$/.test(file))
  .map((file) => ({
    file: file.split(path.sep).join('/'),
    text: readFileSync(path.join(adminSrc, file), 'utf8'),
  }));

/** Tags `<input>` de arquivo na marcação das páginas, componentes e quadros. */
const fileInputs = sources
  .filter(({ file }) => /\.(astro|ts)$/.test(file))
  .flatMap(({ file, text }) =>
    [...text.matchAll(/<input\b[^>]*\btype=["']file["'][^>]*>/g)].map((match) => ({
      file,
      tag: match[0],
    }))
  );

/** Classes e atributos `data-*` das tags: os ganchos que um seletor pode usar para esconder o campo. */
const hooks = new Set(
  fileInputs.flatMap(({ tag }) => [
    ...(/\bclass=["']([^"']*)["']/.exec(tag)?.[1].split(/\s+/).filter(Boolean) ?? []).map(
      (name) => `.${name}`
    ),
    ...[...tag.matchAll(/\b(data-[\w-]+)/g)].map((match) => `[${match[1]}`),
  ])
);

/** SCSS das folhas e dos `<style>` dos `.astro`, sem comentários nem interpolações (`#{…}`). */
const styles = sources.flatMap(({ file, text }) => {
  const blocks = file.endsWith('.scss')
    ? [text]
    : file.endsWith('.astro')
      ? [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1])
      : [];
  return blocks.map((scss) => ({
    file,
    scss: scss
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:])\/\/.*$/gm, '$1')
      .replace(/#\{[^}]*\}/g, '_'),
  }));
});

/**
 * Último composto de cada seletor das regras com `display: none` (blocos internos: no SCSS
 * aninhado, o `& input` de dentro de `.board__upload { … }` chega como `& input`).
 */
const hiddenTargets = styles.flatMap(({ file, scss }) =>
  [...scss.matchAll(/([^{};]*)\{([^{}]*)\}/g)]
    .filter((match) => /(^|[;\s])display\s*:\s*none\b/.test(match[2]))
    .flatMap((match) => match[1].split(','))
    .map((selector) => ({
      file,
      target:
        selector
          .trim()
          .split(/\s*[\s>+~]\s*/)
          .pop() ?? '',
    }))
);

const hidesFileInput = (target: string): boolean =>
  !target.endsWith('[hidden]') &&
  (/(^|[^\w-])input\b/.test(target) ||
    /type=["']?file/.test(target) ||
    [...hooks].some((hook) =>
      new RegExp(`${hook.replace(/[.[\]-]/g, '\\$&')}(?![\\w-])`).test(target)
    ));

describe('envio de arquivo alcançável pelo teclado (#466)', () => {
  it('acha os campos de arquivo do admin (a guarda não roda no vazio)', () => {
    expect(fileInputs.length).toBeGreaterThanOrEqual(7);
    expect(fileInputs.map(({ file }) => file)).toContain(
      'components/pages-content/MusicBoard/MusicBoard.astro'
    );
  });

  it('nenhum campo de arquivo tem `hidden` nem `display: none` na própria tag', () => {
    const offenders = fileInputs.filter(
      ({ tag }) => /\shidden(\s|=|\/?>)/.test(tag) || /display\s*:\s*none/.test(tag)
    );
    expect(offenders).toEqual([]);
  });

  it('nenhuma regra das folhas do admin esconde um campo de arquivo com `display: none`', () => {
    expect(hiddenTargets.length).toBeGreaterThan(0);
    expect(hiddenTargets.filter(({ target }) => hidesFileInput(target))).toEqual([]);
  });

  it('reprova o padrão antigo do "Enviar faixa" e aceita o `[hidden]` dos avisos', () => {
    expect(hidesFileInput('input')).toBe(true);
    expect(hidesFileInput("input[type='file']")).toBe(true);
    expect(hidesFileInput('[data-upload-input]')).toBe(true);
    expect(hidesFileInput('.board__notice[hidden]')).toBe(false);
    expect(hidesFileInput('.archive__bulk[hidden]')).toBe(false);
  });
});
