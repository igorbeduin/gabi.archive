// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * SVGs estáticos sem conteúdo ativo (#563). Um SVG aberto direto no navegador é um documento da
 * origem do site: executa script. Todo `*.svg` de `apps/web/public/` (e do `apps/admin/public/`,
 * gerado) é varrido e reprova com script, evento, HTML embutido, referência ou DTD.
 *
 * Cada regra roda sem diferenciar maiúsculas, com espaços tolerados, no texto cru, no texto com as
 * entidades decodificadas (`o&#110;load`) e nele com os escapes de CSS decodificados (`\75rl(`).
 * Prefixo de namespace conta (`<s:script`, `x:href=`).
 *
 * Limites: é uma lista de padrões proibidos, não um parser de XML nem uma lista de elementos
 * permitidos. Ela erra para o lado seguro (reprova também dentro de comentário ou texto, e reprova
 * `url(#id)` e `href="#id"`, locais e inofensivos: quem precisar deles muda a regra aqui, com
 * review). Não vê: elemento sem nada disso; efeito só de CSS (`image-set("…")`); entidade nomeada
 * fora da tabela (no SVG ela exigiria uma DTD, que já reprova); SVG em linha num `.astro`, ou
 * importado de `src/`; e arquivo com outra extensão servido como SVG. A mídia do R2 é outra origem.
 */

const ROOT = resolve(import.meta.dirname, '../../../..');
const WEB_PUBLIC = join(ROOT, 'apps/web/public');
const ADMIN_PUBLIC = join(ROOT, 'apps/admin/public');
const ADMIN_SYNC = join(ROOT, 'apps/admin/scripts/sync-brand-assets.mjs');

const PREFIX = '(?:[^\\s<>/:]+\\s*:\\s*)?';
const rule = (pattern: string) => new RegExp(pattern, 'i');
const spaced = (word: string) => [...word].join('\\s*');

/** O que reprova: as regras da issue e, no fim, as variações que as contornariam. */
const FORBIDDEN: Record<string, RegExp> = {
  '<script': rule(`<\\s*${PREFIX}script`),
  'atributo on…=': rule('(?<![\\w-])on\\w+\\s*='),
  '<foreignObject': rule(`<\\s*${PREFIX}foreignObject`),
  'href=': rule('href\\s*='),
  'url(': rule('url\\s*\\('),
  '@import': rule('@\\s*import'),
  '<!DOCTYPE': rule('<\\s*!\\s*DOCTYPE'),
  '<!ENTITY': rule('<\\s*!\\s*ENTITY'),
  // `<animate attributeName="href" values="…">` põe o endereço sem um `href=` no texto.
  'attributeName de href ou evento': rule(`attributeName\\s*=\\s*["']?\\s*${PREFIX}(?:href|on\\w)`),
  // Elemento de HTML num namespace (`<h:iframe src=…>`).
  'src= ou srcdoc=': rule('(?<![\\w-])src(?:doc)?\\s*='),
  'javascript:': rule(spaced('javascript:')),
  // XHTML num namespace (`<h:meta http-equiv="refresh">`, `<h:object>`, `formaction`): a classe toda.
  'namespace do XHTML': rule('1999/xhtml'),
};

/** Entidades nomeadas que escreveriam a sintaxe acima (as do XML e as do HTML, se for embutido). */
const NAMED: Record<string, string> = {
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  amp: '&',
  colon: ':',
  equals: '=',
  lpar: '(',
  commat: '@',
  excl: '!',
  Tab: '\t',
  NewLine: '\n',
};

const fromCodePoint = (code: number) =>
  Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';

const decodeEntities = (text: string) =>
  text
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, dec: string) => fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&(\w+);/g, (whole, name: string) => NAMED[name] ?? whole);

const decodeCssEscapes = (text: string) =>
  text
    .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) => fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/\\(.)/g, '$1');

/**
 * Texto do arquivo, ou `null` se não é UTF-8 puro: em UTF-16, por exemplo, o navegador leria um
 * `<script` que a busca não vê. O `.svgz` (gzip) também cai aqui.
 */
function utf8Text(bytes: Uint8Array): string | null {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  const declared = /<\?xml[^>]*\bencoding\s*=\s*["']([^"']*)["']/i.exec(text)?.[1];
  const isUtf8 = declared === undefined || /^utf-?8$/i.test(declared.trim());
  return isUtf8 && !text.includes('\0') ? text : null;
}

/** Os nomes das regras violadas (vazio = passa). */
function svgProblems(source: string | Uint8Array): string[] {
  const text = utf8Text(typeof source === 'string' ? new TextEncoder().encode(source) : source);
  if (text === null) {
    return ['não é UTF-8'];
  }
  const decoded = decodeEntities(text);
  const views = [text, decoded, decodeCssEscapes(decoded)];
  return Object.entries(FORBIDDEN)
    .filter(([, pattern]) => views.some((view) => pattern.test(view)))
    .map(([name]) => name);
}

const svgsUnder = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.svgz?$/i.test(name))
    .sort();

const webSvgs = svgsUnder(WEB_PUBLIC);
// O `public/` do admin fica fora do git: o `sync-brand-assets.mjs` o monta no `predev`/`prebuild`.
const adminSvgs = existsSync(ADMIN_PUBLIC) ? svgsUnder(ADMIN_PUBLIC) : [];

describe('SVGs estáticos sem conteúdo ativo (#563)', () => {
  it('varre os SVGs do site, nas subpastas também', () => {
    expect(webSvgs).toEqual(expect.arrayContaining(['favicon.svg', join('images', 'cursor.svg')]));
  });

  it.each(webSvgs)('apps/web/public/%s', (name) => {
    expect(svgProblems(readFileSync(join(WEB_PUBLIC, name)))).toEqual([]);
  });

  it('todo SVG do admin é cópia de um SVG varrido do site, e o que já foi gerado passa', () => {
    const script = readFileSync(ADMIN_SYNC, 'utf8');
    const copied = [...script.matchAll(/'([^']+\.svgz?)'/gi)].map((m) => m[1]);
    expect(copied).toContain('favicon.svg');
    const known = webSvgs.map((name) => name.split(/[\\/]/).pop());
    for (const name of copied) {
      expect(known).toContain(name);
    }
    for (const name of adminSvgs) {
      expect(svgProblems(readFileSync(join(ADMIN_PUBLIC, name))), name).toEqual([]);
    }
  });
});

describe('o que reprova (#563)', () => {
  const svg = (inner: string, attributes = '') =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"${attributes}>${inner}</svg>`;

  it('um SVG só com formas passa', () => {
    expect(
      svgProblems(`<?xml version="1.0" encoding="UTF-8"?>${svg('<rect fill="#000"/>')}`)
    ).toEqual([]);
    // Nomes parecidos não são evento, endereço nem script.
    expect(svgProblems(svg('<g transform="scale(2)" data-icon="x" font-size="1"/>'))).toEqual([]);
  });

  it.each([
    ['script', svg('<script>alert(1)</script>'), '<script'],
    ['script em maiúsculas', svg('<SCRIPT>alert(1)</SCRIPT>'), '<script'],
    ['script com prefixo', svg('<s:script>alert(1)</s:script>'), '<script'],
    ['evento', svg('', ' onload="alert(1)"'), 'atributo on…='],
    ['evento com espaço e quebra', svg('', '\n\tOnLoad \n= "alert(1)"'), 'atributo on…='],
    ['evento colado no valor anterior', svg('<rect x="0"onclick="a()"/>'), 'atributo on…='],
    ['evento com entidade decimal', svg('', ' o&#110;load="alert(1)"'), 'atributo on…='],
    ['evento com entidade hexadecimal', svg('', ' &#x6F;nload="alert(1)"'), 'atributo on…='],
    ['evento com entidade sem ;', svg('', ' o&#110load="alert(1)"'), 'atributo on…='],
    ['script com entidade', svg('&lt;script&gt;alert(1)'), '<script'],
    ['foreignObject', svg('<foreignobject/>'), '<foreignObject'],
    ['href', svg('<a href="https://x.test">x</a>'), 'href='],
    ['xlink:href', svg('<use xlink:href = "x.svg#a"/>'), 'href='],
    ['href com outro prefixo', svg('<use q:href="x.svg#a"/>'), 'href='],
    ['folha externa', `<?xml-stylesheet href="x.css"?>${svg('')}`, 'href='],
    ['url(', svg('<rect fill="URL( https://x.test/a )"/>'), 'url('],
    ['url( com escape de CSS', svg('<style>a{fill:\\75 rl(//x.test)}</style>'), 'url('],
    ['@import', svg('<style>@IMPORT "x.css";</style>'), '@import'],
    ['@import com escape de CSS', svg('<style>@\\69mport "x.css";</style>'), '@import'],
    ['doctype', `<!doctype svg>${svg('')}`, '<!DOCTYPE'],
    ['entidade de DTD', `<!DOCTYPE svg [<!ENTITY a "b">]>${svg('')}`, '<!ENTITY'],
    [
      'href animado',
      svg('<animate attributeName="xlink:href" values="x"/>'),
      'attributeName de href ou evento',
    ],
    ['iframe de HTML', svg('<h:iframe src="//x.test"/>'), 'src= ou srcdoc='],
    [
      'script com prefixo acentuado',
      svg('<é:script/>', ' xmlns:é="http://www.w3.org/2000/svg"'),
      '<script',
    ],
    [
      'meta refresh de XHTML',
      svg('<h:meta http-equiv="refresh"/>', ' xmlns:h="http://www.w3.org/1999/xhtml"'),
      'namespace do XHTML',
    ],
    ['javascript:', svg('<set to="java&#9;script:alert(1)"/>'), 'javascript:'],
  ])('%s', (_label, source, expected) => {
    expect(svgProblems(source)).toContain(expected);
  });

  it('arquivo que não é UTF-8 reprova, porque a busca não o leria', () => {
    const text = svg('<script>alert(1)</script>');
    const utf16 = new Uint8Array([0xff, 0xfe, ...Buffer.from(text, 'utf16le')]);
    expect(svgProblems(utf16)).toEqual(['não é UTF-8']);
    // UTF-16 sem BOM é UTF-8 válido, com NUL entre as letras.
    expect(svgProblems(new Uint8Array(Buffer.from(text, 'utf16le')))).toEqual(['não é UTF-8']);
    expect(svgProblems(`<?xml version="1.0" encoding="utf-7"?>${svg('')}`)).toEqual([
      'não é UTF-8',
    ]);
    expect(svgProblems(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]))).toEqual(['não é UTF-8']);
  });
});
