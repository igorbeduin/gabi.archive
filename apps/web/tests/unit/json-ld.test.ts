import { describe, expect, it } from 'vitest';
import { jsonLdSafe } from '../../src/lib/json-ld';

// JSON-LD do SeoHead (#183): texto do banco nunca fecha o <script> nem vira HTML.
// A varredura de set:html/innerHTML no site e no admin fica em raw-html-sinks.test.ts (#235).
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
