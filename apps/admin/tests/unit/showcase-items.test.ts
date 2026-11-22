import {
  SHOWCASE_TEXT_MAX_LENGTH,
  SHOWCASE_TEXT_TITLE_MAX_LENGTH,
  type ShowcaseItem,
  ShowcaseMediaItemSchema,
  type ShowcaseTextItem,
} from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import { moveItem } from '../../src/lib/board-ui';
import {
  editTextBlock,
  isTextBlockField,
  newShowcaseMedia,
  showcaseItemRows,
} from '../../src/lib/showcase-items';

/** Blocos de texto do case no modal de edição do admin (#348). */

describe('editTextBlock', () => {
  it('grava texto e título em PT e EN sem apagar o outro idioma', () => {
    const block: ShowcaseTextItem = { type: 'text', text: '' };
    editTextBlock(block, 'text-body', 'Olá');
    editTextBlock(block, 'text-body-en', 'Hello');
    editTextBlock(block, 'text-title', 'FICHA');
    editTextBlock(block, 'text-title-en', 'CREDITS');
    expect(block).toEqual({
      type: 'text',
      text: { pt: 'Olá', en: 'Hello' },
      title: { pt: 'FICHA', en: 'CREDITS' },
    });
  });

  it('título vazio nos dois idiomas sai do documento', () => {
    const block: ShowcaseTextItem = { type: 'text', title: 'FICHA', text: 'x' };
    editTextBlock(block, 'text-title', '');
    expect(block).toEqual({ type: 'text', text: 'x' });
  });

  it('só os campos do bloco de texto são aceitos', () => {
    expect(isTextBlockField('text-body-en')).toBe(true);
    expect(isTextBlockField('media-alt')).toBe(false);
    expect(isTextBlockField(undefined)).toBe(false);
  });
});

describe('moveItem', () => {
  it('troca com o vizinho e devolve a mesma lista fora dos limites', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 2, -1)).toEqual(['a', 'c', 'b']);
    expect(moveItem(list, 0, -1)).toBe(list);
    expect(moveItem(list, 2, 1)).toBe(list);
    expect(moveItem(list, 3, -1)).toBe(list);
    expect(moveItem(list, Number.NaN, 1)).toBe(list);
  });
});

describe('showcaseItemRows', () => {
  const items: ShowcaseItem[] = [
    { type: 'video', src: 'showcase/x-01.mp4' },
    { type: 'text', title: 'FICHA', text: '<script>alert(1)</script>' },
  ];

  it('uma linha por item, com o bloco de texto marcado e os botões de ordem nos limites', () => {
    const html = showcaseItemRows(items, 'Langart');
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html).toContain('data-media-text');
    expect(html).toMatch(/data-action="move-media-up" data-index="0"[^>]*disabled/);
    expect(html).toMatch(/data-action="move-media-down" data-index="1"[^>]*disabled/);
    expect(html).not.toMatch(/data-action="move-media-down" data-index="0"[^>]*disabled/);
  });

  it('os campos do bloco de texto têm o maxlength do schema (#369)', () => {
    const html = showcaseItemRows(items, 'Langart');
    const titles = html.match(/<input type="text" data-field="text-title(?:-en)?"[^>]*>/g) ?? [];
    const bodies = html.match(/<textarea [^>]*data-field="text-body(?:-en)?"[^>]*>/g) ?? [];
    expect(titles).toHaveLength(2);
    expect(bodies).toHaveLength(2);
    for (const tag of titles) {
      expect(tag).toContain(`maxlength="${SHOWCASE_TEXT_TITLE_MAX_LENGTH}"`);
    }
    for (const tag of bodies) {
      expect(tag).toContain(`maxlength="${SHOWCASE_TEXT_MAX_LENGTH}"`);
    }
  });

  it('cada campo do bloco de texto tem o contador "N / limite" no aria-describedby (#474)', () => {
    const html = showcaseItemRows(items, 'Langart');
    const fields = [
      ...html.matchAll(/<(?:input|textarea) [^>]*data-field="(text-[a-z-]+)"[^>]*>/g),
    ];
    expect(fields.map(([, field]) => field)).toEqual([
      'text-title',
      'text-title-en',
      'text-body',
      'text-body-en',
    ]);
    for (const [tag, field] of fields) {
      expect(tag).toContain(`aria-describedby="${field}-1-count"`);
    }
    // O contador vem logo depois do campo (o `input` atualiza o vizinho) e não é região viva:
    // o aviso de texto cortado sai no toast (`role="status"`), não a cada tecla.
    expect(html).toContain(
      `value="FICHA" /><span class="dialog-form__count" id="text-title-1-count">5 / ${SHOWCASE_TEXT_TITLE_MAX_LENGTH}</span>`
    );
    expect(html).toContain(
      `id="text-title-en-1-count">0 / ${SHOWCASE_TEXT_TITLE_MAX_LENGTH}</span>`
    );
    expect(html).toContain(
      `</textarea><span class="dialog-form__count" id="text-body-1-count">25 / ${SHOWCASE_TEXT_MAX_LENGTH}</span>`
    );
    expect(html).toContain(`id="text-body-en-1-count">0 / ${SHOWCASE_TEXT_MAX_LENGTH}</span>`);
    expect(html).not.toContain('aria-live');
  });

  it('o texto do banco é escapado, nunca vira HTML', () => {
    const html = showcaseItemRows(items, 'Langart');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('a mídia não tem campo de alt; a miniatura usa o título do projeto (#384)', () => {
    const image: ShowcaseItem = {
      type: 'image',
      src: 'showcase/x-02.jpg',
      alt: 'Alt antigo',
    };
    const html = showcaseItemRows([image], 'Langart <Estúdio>');
    expect(html).not.toContain('data-field="media-alt');
    expect(html).not.toContain('Alt antigo');
    expect(html).toContain('alt="Langart &lt;Estúdio&gt;"');
  });
});

describe('newShowcaseMedia (#374)', () => {
  it('o anexo enviado não grava fullWidth e passa no schema', () => {
    const media = newShowcaseMedia('image', 'showcase/x-03.jpg', { width: 1200, height: 800 }, [
      'webp',
    ]);
    expect(media).toEqual({
      type: 'image',
      src: 'showcase/x-03.jpg',
      width: 1200,
      height: 800,
      formats: ['webp'],
    });
    expect(ShowcaseMediaItemSchema.parse(media)).not.toHaveProperty('fullWidth');
    // Vídeo com as dimensões que o `readImageSize` real devolve (cai em 1920×1080).
    const video = newShowcaseMedia('video', 'showcase/x-04.mp4', { width: 1920, height: 1080 });
    expect(video).toEqual({ type: 'video', src: 'showcase/x-04.mp4', width: 1920, height: 1080 });
    expect(ShowcaseMediaItemSchema.parse(video)).not.toHaveProperty('fullWidth');
  });
});
