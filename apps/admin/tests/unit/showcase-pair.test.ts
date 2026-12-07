import { parseShowcaseCase, type ShowcaseItem } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  editPageItems,
  pairState,
  showcaseItemRows,
  togglePair,
} from '../../src/lib/showcase-items';

/** "Lado a lado" na "Página do projeto" (#725): duas mídias numa linha, nunca três. */

const image = (n: number, pairWithNext?: boolean): ShowcaseItem => ({
  type: 'image',
  src: `showcase/x-${n}.jpg`,
  ...(pairWithNext ? { pairWithNext } : {}),
});
const text: ShowcaseItem = { type: 'text', text: 'Ficha' };
const flags = (items: ShowcaseItem[] | null | undefined) =>
  items?.map((item) => (item.type !== 'text' && item.pairWithNext ? 1 : 0));
const valid = (media: ShowcaseItem[]) =>
  parseShowcaseCase({ title: 'X', slug: 'x', category: 'trabalhos', media });

describe('pairState e togglePair', () => {
  it('liga e desfaz o par com a mídia seguinte', () => {
    const items = [image(1), image(2), image(3)];
    expect(pairState(items, 0)).toBe('off');
    const paired = togglePair(items, 0);
    expect(flags(paired)).toEqual([1, 0, 0]);
    expect(pairState(paired ?? [], 0)).toBe('on');
    const undone = togglePair(paired ?? [], 0);
    expect(undone?.[0]).toEqual(image(1));
    expect(() => valid(paired ?? [])).not.toThrow();
  });

  it('nunca três numa linha: a segunda do par e a anterior a um par não ligam', () => {
    const items = [image(1, true), image(2), image(3)];
    expect(pairState(items, 1)).toBeNull();
    expect(togglePair(items, 1)).toBeNull();
    const before = [image(1), image(2, true), image(3)];
    expect(pairState(before, 0)).toBeNull();
  });

  it('texto, o último item e a mídia antes de um texto não ligam', () => {
    const items = [image(1), text, image(2)];
    expect(pairState(items, 0)).toBeNull();
    expect(pairState(items, 1)).toBeNull();
    expect(pairState(items, 2)).toBeNull();
  });
});

describe('editPageItems com pares (#725)', () => {
  it('pair-media liga e mantém o foco no botão do item', () => {
    const edit = editPageItems([image(1), image(2)], 'pair-media', 0);
    expect(flags(edit?.items)).toEqual([1, 0]);
    expect(edit?.focus).toBe(0);
    expect(editPageItems([image(1), text], 'pair-media', 0)).toBeNull();
  });

  it('subir, descer ou remover uma mídia do par desfaz o par, sem trocar de parceiro', () => {
    const items = [image(1, true), image(2), image(3)];
    const up = editPageItems(items, 'move-media-up', 2);
    expect(up?.items.map((item) => (item.type === 'text' ? '' : item.src))).toEqual([
      'showcase/x-1.jpg',
      'showcase/x-3.jpg',
      'showcase/x-2.jpg',
    ]);
    expect(flags(up?.items)).toEqual([0, 0, 0]);
    expect(flags(editPageItems(items, 'move-media-down', 0)?.items)).toEqual([0, 0, 0]);
    expect(flags(editPageItems(items, 'remove-media', 1)?.items)).toEqual([0, 0]);
    // Mexer longe do par não o desfaz.
    const far = [image(1, true), image(2), image(3), image(4)];
    expect(flags(editPageItems(far, 'move-media-down', 2)?.items)).toEqual([1, 0, 0, 0]);
    for (const action of ['move-media-up', 'move-media-down', 'remove-media']) {
      for (const index of [0, 1, 2]) {
        const edit = editPageItems(items, action, index);
        expect(() => valid(edit?.items ?? items), `${action} ${index}`).not.toThrow();
      }
    }
  });
});

describe('showcaseItemRows com pares (#725)', () => {
  it('o botão "Lado a lado" tem o estado em aria-pressed e as duas linhas ficam marcadas', () => {
    const html = showcaseItemRows([image(1, true), image(2), image(3), text], 'Langart');
    expect(html).toContain(
      'data-action="pair-media" data-index="0" aria-pressed="true" aria-label="Item 1 lado a lado com o item 2">Lado a lado</button>'
    );
    // A segunda do par e a mídia antes do texto não têm o botão.
    expect(html).not.toContain('data-action="pair-media" data-index="1"');
    expect(html).not.toContain('data-action="pair-media" data-index="2"');
    expect(html).toMatch(/data-media-index="0" data-pair="first"/);
    expect(html).toMatch(/data-media-index="1" data-pair="second"/);
    expect(html).not.toMatch(/data-media-index="2"[^>]*data-pair/);
  });

  it('a segunda linha do par diz ao leitor de tela com quem está; dois pares seguidos ficam separados', () => {
    const html = showcaseItemRows([image(1, true), image(2), image(3, true), image(4)], 'Langart');
    expect(html).toContain(
      '<span class="project-page__num">2</span><span class="visually-hidden">(lado a lado com o item 1)</span>'
    );
    expect(html).toContain(
      '<span class="project-page__num">4</span><span class="visually-hidden">(lado a lado com o item 3)</span>'
    );
    expect([...html.matchAll(/data-pair="(\w+)"/g)].map(([, role]) => role)).toEqual([
      'first',
      'second',
      'first',
      'second',
    ]);
    // O botão do 3º abre o segundo par; o do 2º não existe (seriam três numa linha).
    expect(html).toContain('data-action="pair-media" data-index="2" aria-pressed="true"');
    expect(html).not.toContain('data-action="pair-media" data-index="1"');
  });
});
