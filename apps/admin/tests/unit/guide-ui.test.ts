// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARCHIVE_GUIDE } from '../../src/lib/archive-guide';
import { type GuideHost, mountGuide } from '../../src/lib/guide-ui';

/**
 * #380 — guarda dos Guias: sem alguma peça do cartão no menu (outra tela, markup antigo), os Guias
 * não montam e não derrubam o quadro. O jsdom também não tem a Popover API.
 */

const host: GuideHost<unknown> = {
  snapshot: () => null,
  loadFailed: () => false,
  onStart: vi.fn(),
  openPiece: vi.fn(),
  openFirst: vi.fn(),
};

function el(tag: string, attrs: string[], ...children: Node[]): HTMLElement {
  const node = document.createElement(tag);
  for (const attr of attrs) {
    node.setAttribute(attr, '');
  }
  node.append(...children);
  return node;
}

/** O menu dos Guias como o `AdminNav` monta, sem as partes de `skip`. */
function guideMenu(skip: string[] = []): HTMLElement {
  const part = (tag: string, attr: string, ...children: Node[]) =>
    skip.includes(attr) ? document.createTextNode('') : el(tag, [attr], ...children);
  return el(
    'aside',
    ['data-admin-nav'],
    part(
      'section',
      'data-guide-card',
      part('p', 'data-guide-status'),
      part('div', 'data-guide-body')
    ),
    part('p', 'data-guide-live'),
    part(
      'button',
      'data-guide-button',
      part('span', 'data-guide-badge', part('span', 'data-guide-count'))
    )
  );
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('Guias do Acervo: guarda do cartão (#380)', () => {
  it('monta com todas as peças, mesmo sem a Popover API', () => {
    const board = el('div', []);
    document.body.append(guideMenu(), board);
    expect('showPopover' in HTMLElement.prototype).toBe(false);
    expect(mountGuide(board, ARCHIVE_GUIDE, host)).not.toBeNull();
  });

  for (const missing of [
    'data-guide-button',
    'data-guide-card',
    'data-guide-status',
    'data-guide-body',
    'data-guide-badge',
    'data-guide-count',
    'data-guide-live',
  ]) {
    it(`sem ${missing}, não monta e não lança erro`, () => {
      const board = el('div', []);
      document.body.append(guideMenu([missing]), board);
      expect(() => mountGuide(board, ARCHIVE_GUIDE, host)).not.toThrow();
      expect(mountGuide(board, ARCHIVE_GUIDE, host)).toBeNull();
    });
  }
});
