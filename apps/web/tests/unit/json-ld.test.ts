import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { jsonLdSafe } from '../../src/lib/json-ld';

// JSON-LD do SeoHead (#183): texto do banco nunca fecha o <script> nem vira HTML.
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

describe('jsonLdSafe', () => {
  const hostile = {
    '@context': 'https://schema.org',
    name: '</script><script>alert(1)</script> & <b>x</b>',
    description: `linha${LS}separador${PS}fim`,
  };

  it('não deixa <, > nem & crus (nada fecha o bloco <script>)', () => {
    const out = jsonLdSafe(hostile);
    for (const ch of ['<', '>', '&', LS, PS]) {
      expect(out).not.toContain(ch);
    }
    expect(out).toContain('\\u003c/script\\u003e');
  });

  it('o JSON continua válido e idêntico depois do parse', () => {
    expect(JSON.parse(jsonLdSafe(hostile))).toEqual(hostile);
  });

  it('dentro de um documento HTML, o bloco continua um único <script> com o JSON inteiro', () => {
    const doc = new DOMParser().parseFromString(
      `<head><script type="application/ld+json">${jsonLdSafe(hostile)}</script></head>`,
      'text/html'
    );
    const scripts = doc.querySelectorAll('script');
    expect(scripts).toHaveLength(1);
    expect(JSON.parse(scripts[0]?.textContent ?? '')).toEqual(hostile);
  });

  it('o JSON.stringify cru (o código antigo) quebrava o bloco', () => {
    const doc = new DOMParser().parseFromString(
      `<head><script type="application/ld+json">${JSON.stringify(hostile)}</script></head>`,
      'text/html'
    );
    expect(doc.querySelectorAll('script').length).toBeGreaterThan(1);
  });
});

describe('HTML cru no site (#183)', () => {
  const SRC = join(import.meta.dirname, '../../src');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]
    );
  const sources = files(SRC)
    .filter((path) => /\.(astro|tsx?|jsx?|mjs)$/.test(path))
    .map((path) => ({ path: path.slice(SRC.length + 1), text: readFileSync(path, 'utf8') }));

  it('todo set:html é exatamente uma chamada jsonLdSafe(<nome>), sem nada em volta', () => {
    let count = 0;
    for (const { path, text } of sources) {
      for (const match of text.matchAll(/set:html\s*=/g)) {
        count += 1;
        const rest = text.slice(match.index ?? 0);
        expect(rest, path).toMatch(/^set:html\s*=\s*\{\s*jsonLdSafe\(\s*\w+\s*\)\s*\}/);
      }
    }
    expect(count).toBeGreaterThan(0);
  });

  it('nenhum innerHTML, outerHTML, insertAdjacentHTML nem document.write no site', () => {
    for (const { path, text } of sources) {
      expect(text, path).not.toMatch(
        /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b|document\.write/
      );
    }
  });
});
