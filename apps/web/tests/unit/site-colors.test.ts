import { describe, expect, it } from 'vitest';
import { siteColorStyle } from '../../src/lib/site-colors';

/**
 * #748 — as cores do `site.json` viram variáveis CSS no `style` do `<html>` (o `Layout`), só as
 * definidas e só hex de 6 algarismos validado de novo: o valor entra num atributo `style`.
 */
describe('siteColorStyle (#748)', () => {
  it('sem cores, nada: o `<html>` fica com a paleta da #702', () => {
    expect(siteColorStyle(undefined)).toBeUndefined();
    expect(siteColorStyle({})).toBeUndefined();
  });

  it('uma variável por cor definida, em minúsculas, na ordem do menu e a bandeja por último', () => {
    expect(siteColorStyle({ contato: '#E0E0A0', colagensTray: '#4a7fd0', about: '#a8d8ea' })).toBe(
      '--nav-about:#a8d8ea;--nav-contato:#e0e0a0;--colagens-tray:#4a7fd0'
    );
  });

  it('descarta o que não é hex de 6 algarismos, mesmo que chegue sem passar pelo schema', () => {
    const hostile = {
      about: '#ffc6f7;background:url(https://x)',
      archive: 'red',
      colagens: '#fff',
      branding: '"><script>',
      trabalhos: '#95b7b7',
      colagensTray: 'var(--x)',
    };
    expect(siteColorStyle(hostile)).toBe('--nav-trabalhos:#95b7b7');
  });
});
