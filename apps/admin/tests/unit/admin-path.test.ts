import { describe, expect, it } from 'vitest';
import { adminPathOf } from '../../src/lib/admin-path';
import { adminSectionOf } from '../../src/lib/admin-section';

/** #645 — o caminho da tela sem as barras do fim, em tempo linear. */
describe('adminPathOf (#645)', () => {
  it('tira só as barras do fim', () => {
    expect(adminPathOf('/admin')).toBe('/admin');
    expect(adminPathOf('/admin/')).toBe('/admin');
    expect(adminPathOf('/admin/site///')).toBe('/admin/site');
    expect(adminPathOf('//admin//site/')).toBe('//admin//site');
    expect(adminPathOf('/')).toBe('/');
    expect(adminPathOf('///')).toBe('/');
    expect(adminPathOf('')).toBe('/');
  });

  it('dá o mesmo que a expressão de antes em todo texto curto', () => {
    let texts = [''];
    for (let length = 0; length <= 6; length += 1) {
      for (const text of texts) {
        expect(adminPathOf(text), JSON.stringify(text)).toBe(text.replace(/\/+$/, '') || '/');
      }
      texts = texts.flatMap((text) => ['/', 'a', '\n'].map((char) => text + char));
    }
  });

  it('é linear num caminho com milhares de barras, no menu e na seção', () => {
    // O AdminNav chama `adminPathOf` e o AdminLayout chama `adminSectionOf` a cada página. A
    // expressão de antes levava centenas de ms aqui.
    const paths = [`${'/'.repeat(16_000)}a`, `/admin${'/'.repeat(16_000)}a`, '/'.repeat(16_000)];
    const start = performance.now();
    for (const path of paths) {
      adminPathOf(path);
      adminSectionOf(path);
    }
    expect(performance.now() - start).toBeLessThan(50);
  });
});
