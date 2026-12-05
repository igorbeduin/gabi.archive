import { describe, expect, it } from 'vitest';
import { growthRatio, LINEAR_RATIO_MAX } from '../../../../scripts/test-support/linear-time.ts';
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
    // Dez vezes mais barras não custam mais que dez caminhos menores (#746: razão, não teto em ms).
    const paths = [(s: string) => `${s}a`, (s: string) => `/admin${s}a`, (s: string) => s];
    for (const path of paths) {
      const ratio = growthRatio((size) => {
        const input = path('/'.repeat(size));
        return () => {
          adminPathOf(input);
          adminSectionOf(input);
        };
      }, 1600);
      expect(ratio, path('//')).toBeLessThan(LINEAR_RATIO_MAX);
    }
  });
});
