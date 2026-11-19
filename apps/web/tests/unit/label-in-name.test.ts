import { describe, expect, it } from 'vitest';
import { ui } from '../../src/lib/i18n';
import { labelWithVisibleText } from '../../src/lib/label-in-name';

/** O nome acessível começa pelo texto visível (WCAG 2.5.3, #548), sem ligar para a caixa. */
function startsWithVisible(name: string, visible: string): boolean {
  return name.toLocaleLowerCase().startsWith(visible.toLocaleLowerCase());
}

describe('labelWithVisibleText (#548)', () => {
  it('starts with the visible text and keeps the action after it', () => {
    expect(labelWithVisibleText('música off', 'Tocar música', 'pt')).toBe(
      'Música off, tocar música'
    );
    expect(labelWithVisibleText('contato.exe', 'Abrir contato', 'pt')).toBe(
      'Contato.exe, abrir contato'
    );
    expect(labelWithVisibleText('music on', 'Pause music', 'en')).toBe('Music on, pause music');
  });

  it('collapses the whitespace of DOM text', () => {
    expect(labelWithVisibleText('  música\n   off ', 'Tocar música', 'pt')).toBe(
      'Música off, tocar música'
    );
  });

  it('uses only the visible text when there is no action (music waiting for a gesture)', () => {
    expect(labelWithVisibleText('música clique para tocar', '', 'pt')).toBe(
      'Música clique para tocar'
    );
    expect(labelWithVisibleText('music click to play', '', 'en')).toBe('Music click to play');
  });

  it('falls back to the action alone without visible text', () => {
    expect(labelWithVisibleText('', 'Tocar música', 'pt')).toBe('Tocar música');
  });

  it('changes case with the given locale, not the runtime default', () => {
    // Em turco, o "i" minúsculo sobe para "İ" e o "I" maiúsculo desce para "ı".
    expect(labelWithVisibleText('ikon', 'Içeri', 'tr')).toBe('İkon, ıçeri');
    expect(labelWithVisibleText('ikon', 'Içeri', 'en')).toBe('Ikon, içeri');
  });

  for (const locale of ['pt', 'en'] as const) {
    it(`builds names that contain the visible text in ${locale}`, () => {
      const t = ui(locale);
      const contact = `${t.contact.word}.exe`;
      expect(
        startsWithVisible(labelWithVisibleText(contact, t.contact.open, locale), contact)
      ).toBe(true);
      for (const state of ['off', 'on', t.music.waiting]) {
        const visible = `${t.music.word} ${state}`;
        for (const action of [t.music.play, t.music.pause, '']) {
          expect(startsWithVisible(labelWithVisibleText(visible, action, locale), visible)).toBe(
            true
          );
        }
      }
    });
  }
});
