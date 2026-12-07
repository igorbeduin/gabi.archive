import type { DirectoryItem, ShowcaseCase, ShowcaseItem } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import { dataTableMarkup } from '../../src/lib/data-table';
import {
  DIRECTORY_COLUMNS,
  DIRECTORY_DIALOG_TITLE_ID,
  directoryDialogMarkup,
  directoryRowMarkup,
  emptyCase,
} from '../../src/lib/directory-board';
import { editPageItems, mediaThumbMarkup, pageItemsLabel } from '../../src/lib/showcase-items';
import { expectNoRawHostile, HOSTILE, HOSTILE_ESCAPED } from './hostile-html';

/** #412 — Branding e Trabalhos em tabela, com o projeto e a "Página do projeto" num modal. */

function project(extra: Partial<DirectoryItem> = {}): DirectoryItem {
  return {
    id: 'a-leste',
    slug: 'a-leste',
    title: 'A Leste',
    category: 'trabalhos',
    hover: { key: 'hover/a-leste.jpg' },
    ...extra,
  };
}

const image = (n: number): ShowcaseItem => ({
  type: 'image',
  src: `showcase/a-leste-${String(n).padStart(2, '0')}.jpg`,
});

/** O caso do aceite: 11 itens (10 imagens e 1 texto) na página do projeto. */
function elevenItems(): ShowcaseItem[] {
  const items = Array.from({ length: 10 }, (_, i) => image(i + 1));
  items.splice(3, 0, { type: 'text', title: 'FICHA', text: 'Texto' });
  return items;
}

function showcase(media: ShowcaseItem[], title: ShowcaseCase['title'] = 'A Leste'): ShowcaseCase {
  return { title, slug: 'a-leste', category: 'trabalhos', media };
}

describe('tabela de Branding e Trabalhos', () => {
  it('colunas Nº, Projeto, Página do projeto e Título em inglês', () => {
    const html = dataTableMarkup({
      caption: 'c',
      columns: DIRECTORY_COLUMNS,
      rows: '',
      emptyLabel: '',
    });
    expect(html).toContain('<th scope="col" class="data-table__num">Nº</th>');
    expect(html.match(/<th [^>]*>([^<]*)</g)?.map((th) => th.replace(/<[^>]*>|</g, ''))).toEqual([
      'Nº',
      'Projeto',
      'Página do projeto',
      'Título em inglês',
    ]);
  });

  it('a linha traz posição, hover 80 × 50, título, endereço, contagem da página e o EN', () => {
    const html = directoryRowMarkup(project(), showcase(elevenItems()), 2, false);
    expect(html).toContain('<td class="data-table__num">2</td>');
    expect(html).toContain('data-table__thumb data-table__thumb--wide');
    expect(html).toContain('<span data-item-title>A Leste</span>');
    expect(html).toContain('<span class="data-table__id">/showcase/a-leste</span>');
    expect(html).toContain('<td>10 imagens e 1 texto</td>');
    expect(html).toContain('<td class="data-table__none">Usa o PT</td>');
    const translated = showcase([], { pt: 'A Leste', en: 'The East' });
    const done = directoryRowMarkup(project(), translated, 1, true);
    expect(done).toContain('<td>só o hover</td>');
    expect(done).toContain('<td>Feito</td>');
    expect(done).toContain('data-table__row is-selected');
  });

  it('projeto novo sem hover mostra "Sem hover"; o texto do banco é escapado', () => {
    const item = project({ title: '<b>Novo</b>', hover: { key: 'hover/pending.jpg' } });
    const html = directoryRowMarkup(item, emptyCase(item), 1, false);
    expect(html).toContain('Sem hover');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;Novo&lt;/b&gt;');
  });

  it('id, título e slug hostis saem escapados uma vez só, na linha e na célula (#458)', () => {
    const item = project({ id: HOSTILE, title: HOSTILE, slug: HOSTILE });
    const html = directoryRowMarkup(item, showcase([], { pt: HOSTILE, en: HOSTILE }), 1, false);
    expectNoRawHostile(html);
    expect(html).toContain(`data-item="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`data-id="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`<span data-item-title>${HOSTILE_ESCAPED}</span>`);
    expect(html).toContain(`<span class="data-table__id">/showcase/${HOSTILE_ESCAPED}</span>`);
  });
});

describe('modal do projeto', () => {
  const order = ['fylhas-do-dragao', 'a-leste', 'djs-gostosas'];
  const html = directoryDialogMarkup(
    project(),
    showcase(elevenItems()),
    order,
    '/showcase/a-leste'
  );

  it('cabeçalho, posição, ↑ ↓, Apagar e o rodapé com Anterior, Próxima e Concluir', () => {
    expect(html).toContain(`id="${DIRECTORY_DIALOG_TITLE_ID}"`);
    expect(html).toContain('Posição 2 de 3');
    expect(html).toContain('data-action="move-up"');
    expect(html).toContain('Apagar projeto');
    expect(html).toContain('data-action="prev"');
    expect(html).toContain('data-action="next"');
    expect(html).toContain('Concluir');
  });

  it('em cima, o hover com a explicação e "Trocar fundo de hover"; ao lado, títulos e slug', () => {
    expect(html).toContain('o visual que aparece ao passar o mouse na listagem');
    expect(html).toContain('Trocar fundo de hover');
    expect(html).toContain('placeholder="Usa o título PT"');
    expect(html).toContain('Endereço da página (slug)');
    expect(html.indexOf('data-field="hover-file"')).toBeLessThan(html.indexOf('data-media-list'));
  });

  it('a "Página do projeto" lista os 11 itens, com miniatura nas mídias e ↑ ↓ Remover em todos', () => {
    expect(html).toContain('Página do projeto: 10 imagens e 1 texto');
    expect(html.match(/data-media-index=/g)).toHaveLength(11);
    expect(html.match(/class="project-page__thumb"><img /g)).toHaveLength(10);
    expect(html.match(/data-action="remove-media"/g)).toHaveLength(11);
    expect(html).toContain('data-field="text-title" data-index="3"');
    expect(html).toContain('Adicionar imagem ou vídeo');
    expect(html).toContain('data-action="add-text"');
  });

  it('projeto sem hover pede o envio', () => {
    const item = project({ hover: { key: 'hover/pending.jpg' } });
    const pending = directoryDialogMarkup(item, emptyCase(item), [item.id], '/x');
    expect(pending).toContain('Enviar fundo de hover');
    expect(pending).toContain('Página do projeto: só o hover');
  });

  it('campo Ano (#721): o ano salvo, ou vazio com "Sem ano" no case sem ano', () => {
    const withYear = directoryDialogMarkup(project({ year: 2026 }), showcase([]), order, '/x');
    expect(withYear).toMatch(
      /<label class="edit-form__label">Ano<input [^>]*data-field="year" value="2026"/
    );
    expect(withYear).toContain('inputmode="numeric"');
    expect(html).toContain('data-field="year" value="" placeholder="Sem ano"');
  });

  it('cor da fonte (#720): o hex salvo nos dois campos e na amostra; sem cor, vazio', () => {
    const withColor = directoryDialogMarkup(
      project({ textColor: '#9ad1d4' }),
      showcase([]),
      order,
      '/x'
    );
    expect(withColor).toContain('type="color" data-field="text-color-picker" value="#9ad1d4"');
    expect(withColor).toContain('data-field="text-color" value="#9ad1d4" placeholder="Sem cor"');
    expect(withColor).toContain(
      'data-text-sample aria-hidden="true" style="color: #9ad1d4">A Leste</span>'
    );
    expect(html).toContain('data-field="text-color" value="" placeholder="Sem cor"');
    expect(html).toContain('data-text-sample aria-hidden="true">A Leste</span>');
  });

  it('seletor de cor (#764): prévia com a mídia de hover, contraste em região viva e conta-gotas', () => {
    expect(html).toMatch(
      /<div class="color-picker__stage" data-color-stage data-media-url="https:\/\/[^"]+\/hover\/a-leste\.jpg" data-media-kind="image">/
    );
    expect(html).toContain('<p class="color-picker__contrast" data-contrast></p>');
    expect(html).toContain(
      '<p class="visually-hidden" data-contrast-live role="status" aria-live="polite" aria-atomic="true"></p>'
    );
    expect(html).toContain(
      'class="board__btn color-picker__dropper" data-action="eyedropper" hidden>Conta-gotas</button>'
    );
    const video = directoryDialogMarkup(
      project({ hover: { key: 'hover/a-leste.mp4' } }),
      showcase([]),
      order,
      '/x'
    );
    expect(video).toContain('data-media-kind="video"');
    const pending = directoryDialogMarkup(
      project({ hover: { key: 'hover/a-leste/pending.jpg' } }),
      showcase([]),
      order,
      '/x'
    );
    // Sem miniatura no topo: o envio do fundo fica embaixo da prévia grande.
    expect(html).not.toContain('data-preview');
    expect(html).toContain('</div><p class="visually-hidden" data-stage-state></p>');
    expect(html.indexOf('data-color-stage')).toBeLessThan(html.indexOf('data-field="hover-file"'));
    expect(html.indexOf('data-field="hover-file"')).toBeLessThan(
      html.indexOf('data-field="text-color-picker"')
    );
    expect(pending).toContain('data-media-url=""');
    expect(pending).toContain('Enviar fundo de hover');
    expect(pending).toContain('Envie o fundo de hover para ver a prévia');
  });

  it('cor da fonte (#720): um valor fora do hex nunca vira style da amostra', () => {
    const hostile = directoryDialogMarkup(
      project({ textColor: '#fff; background: url(x)' }),
      showcase([]),
      order,
      '/x'
    );
    // Só o `value` do campo (escapado) traz o texto; a amostra fica sem `style`.
    const sampleTag = hostile.match(/<span[^>]*data-text-sample[^>]*>/)?.[0];
    expect(sampleTag).toBe('<span class="text-sample" data-text-sample aria-hidden="true">');
  });
});

describe('itens da página do projeto', () => {
  it('conta imagens, vídeos e textos; vazia, "só o hover"', () => {
    expect(pageItemsLabel([])).toBe('só o hover');
    expect(pageItemsLabel(elevenItems())).toBe('10 imagens e 1 texto');
    const video: ShowcaseItem = { type: 'video', src: 'showcase/x.mp4' };
    expect(pageItemsLabel([image(1), video, { type: 'text', text: 'a' }])).toBe(
      '1 imagem, 1 vídeo e 1 texto'
    );
  });

  it('a segunda imagem sobe ao topo sem sair do modal, e o foco a acompanha', () => {
    const items = elevenItems();
    const up = editPageItems(items, 'move-media-up', 1);
    expect(up?.items[0]).toBe(items[1]);
    expect(up?.focus).toBe(0);
    expect(editPageItems(items, 'move-media-up', 0)).toBeNull();
    expect(editPageItems(items, 'move-media-down', 10)).toBeNull();
  });

  it('Adicionar texto põe um bloco vazio no fim; Remover tira só aquele item', () => {
    const items = elevenItems();
    const added = editPageItems(items, 'add-text', Number.NaN);
    expect(added?.items).toHaveLength(12);
    expect(added?.items[11]).toEqual({ type: 'text', text: '' });
    expect(added?.focus).toBe(11);
    const removed = editPageItems(items, 'remove-media', 3);
    expect(removed?.items.some((item) => item.type === 'text')).toBe(false);
    expect(removed?.focus).toBe(3);
    expect(editPageItems([image(1)], 'remove-media', 0)?.focus).toBe(-1);
  });

  it('vídeo vira <video> mudo; imagem, <img> com o título do projeto no alt (#384)', () => {
    expect(mediaThumbMarkup('showcase/x.mp4', 'A "Leste"')).toMatch(
      /^<video src="[^"]+x\.mp4" muted [^>]*aria-label="A &quot;Leste&quot;"><\/video>$/
    );
    expect(mediaThumbMarkup('showcase/x.jpg', 'A Leste')).toMatch(/^<img [^>]*alt="A Leste"/);
  });
});

describe('modal do projeto com texto hostil (#458)', () => {
  it('título, slug, hover, link e itens da página saem escapados', () => {
    const item = project({
      id: HOSTILE,
      title: HOSTILE,
      slug: HOSTILE,
      hover: { key: `hover/${HOSTILE}.jpg` },
    });
    const media: ShowcaseItem[] = [
      { type: 'image', src: `showcase/${HOSTILE}.jpg` },
      { type: 'text', title: { pt: HOSTILE, en: HOSTILE }, text: { pt: HOSTILE, en: HOSTILE } },
    ];
    const html = directoryDialogMarkup(
      item,
      showcase(media, { pt: HOSTILE, en: HOSTILE }),
      [HOSTILE],
      `/showcase/${HOSTILE}`
    );
    expectNoRawHostile(html);
    expect(html).toContain(`data-dialog-title>${HOSTILE_ESCAPED}</h2>`);
    for (const field of ['title', 'title-en', 'slug']) {
      expect(html).toContain(`data-field="${field}" value="${HOSTILE_ESCAPED}"`);
    }
    expect(html).toContain(`href="/showcase/${HOSTILE_ESCAPED}" data-public-link`);
    // Sem miniatura no topo (#764): a URL do hover só aparece, escapada, na prévia do seletor.
    expect(html).toContain(`hover/${HOSTILE_ESCAPED}.jpg" data-media-kind="image"`);
    expect(html).toContain(`showcase/${HOSTILE_ESCAPED}.jpg" alt="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`O que aparece em /showcase/${HOSTILE_ESCAPED}, nesta ordem.`);
    expect(html).toContain(`"text-title-1-count" value="${HOSTILE_ESCAPED}" />`);
    expect(html).toContain(`"text-body-1-count">${HOSTILE_ESCAPED}</textarea>`);
  });
});
