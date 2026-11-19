import type { MusicManifest, MusicTrack } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import { dataTableMarkup } from '../../src/lib/data-table';
import {
  formatDuration,
  MUSIC_COLUMNS,
  musicChangeCount,
  musicDialogMarkup,
  musicRowMarkup,
} from '../../src/lib/music-board';
import { expectNoRawHostile, HOSTILE, HOSTILE_ESCAPED } from './hostile-html';

/** #413 — Música em tabela com edição em modal, no padrão do Acervo (#379). */

function track(id: string, extra: Partial<MusicTrack> = {}): MusicTrack {
  return { id, key: `music/${id}-abc.mp3`, ext: 'mp3', title: id, ...extra };
}

const kawaii = track('kawaii-8bit', {
  title: 'Kawaii 8bit',
  artist: 'haruta',
  duration: 67.3,
  credit: 'CC0 — opengameart.org/content/kawaii-8bit',
});

function manifest(extra: Partial<MusicManifest> = {}): MusicManifest {
  return {
    version: 1,
    catalog: 'music',
    mode: 'loop',
    order: ['happy-lullaby', 'kawaii-8bit'],
    items: { 'happy-lullaby': track('happy-lullaby', { duration: 39.6 }), 'kawaii-8bit': kawaii },
    ...extra,
  };
}

describe('tabela da Música', () => {
  it('colunas Nº, Faixa, Duração (à direita, tabular) e Crédito', () => {
    const html = dataTableMarkup({
      caption: 'c',
      columns: MUSIC_COLUMNS,
      rows: '',
      emptyLabel: '',
    });
    expect(html).toContain('<th scope="col" class="data-table__num">Nº</th>');
    expect(html).toContain('<th scope="col">Faixa</th>');
    expect(html).toContain('<th scope="col" class="data-table__num">Duração</th>');
    expect(html).toContain('<th scope="col">Crédito</th>');
    expect(html.match(/<th /g)).toHaveLength(4);
  });

  it('a linha traz posição, título e artista, duração m:ss e crédito, sem miniatura', () => {
    const html = musicRowMarkup(kawaii, 2, false);
    expect(html).toContain('<td class="data-table__num">2</td>');
    expect(html).toContain('<span data-item-title>Kawaii 8bit</span>');
    expect(html).toContain('<span class="data-table__id">haruta</span>');
    expect(html).toContain('<td class="data-table__num">1:07</td>');
    expect(html).toContain('<td>CC0 — opengameart.org/content/kawaii-8bit</td>');
    expect(html).toContain('data-action="select" data-id="kawaii-8bit"');
    expect(html).not.toContain('data-table__thumb');
    expect(html).not.toContain('is-selected');
    expect(musicRowMarkup(kawaii, 2, true)).toContain('data-table__row is-selected');
  });

  it('sem artista, crédito ou duração: os avisos no lugar; "toca sozinha" no modo de uma faixa', () => {
    const html = musicRowMarkup(track('x'), 1, false, true);
    expect(html).toContain('<span class="data-table__id">Sem artista · toca sozinha</span>');
    expect(html).toContain('<td class="data-table__num">—</td>');
    expect(html).toContain('<td class="data-table__none">Sem crédito</td>');
  });

  it('escapa título, artista e crédito (vêm do banco)', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const html = musicRowMarkup(track('x', { title: evil, artist: evil, credit: evil }), 1, false);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('a linha da tabela com id, título e artista hostis escapa uma vez só (#458)', () => {
    const hostile = track(HOSTILE, { title: HOSTILE, artist: HOSTILE, credit: HOSTILE });
    const html = musicRowMarkup(hostile, 1, false);
    expectNoRawHostile(html);
    expect(html).toContain(`data-id="${HOSTILE_ESCAPED}"`);
    expect(html).toContain(`<span data-item-title>${HOSTILE_ESCAPED}</span>`);
    expect(html).toContain(`<span class="data-table__id">${HOSTILE_ESCAPED}</span>`);
  });

  it('formatDuration arredonda para m:ss', () => {
    expect(formatDuration(67.3)).toBe('1:07');
    expect(formatDuration(39.6)).toBe('0:40');
    expect(formatDuration(undefined)).toBe('—');
  });
});

describe('modal da faixa', () => {
  it('posição, ↑ ↓, Tirar faixa, os três campos, a duração, Trocar arquivo e a navegação', () => {
    const html = musicDialogMarkup(kawaii, ['happy-lullaby', 'kawaii-8bit']);
    expect(html).toContain('<span data-position>Posição 2 de 2</span>');
    expect(html).toContain('data-action="move-up"');
    expect(html).toContain('data-action="move-down"');
    expect(html).toContain('data-action="delete">Tirar faixa</button>');
    expect(html).toMatch(/Título<input type="text" data-field="title" value="Kawaii 8bit"/);
    expect(html).toMatch(/Artista<input type="text" data-field="artist" value="haruta"/);
    expect(html).toContain('Crédito / licença<input type="text" data-field="credit"');
    expect(html).toContain('Duração 1:07');
    expect(html).toContain('Trocar arquivo');
    expect(html).toContain('data-field="file"');
    expect(html).toContain('data-action="prev"');
    expect(html).toContain('data-action="next"');
    expect(html).toContain('data-dialog-close>Concluir</button>');
  });

  it('não existe campo de alt (#384)', () => {
    expect(musicDialogMarkup(kawaii, ['kawaii-8bit'])).not.toMatch(/\balt\b/i);
  });

  it('título, artista, crédito e chave hostis saem escapados em todo lugar (#458)', () => {
    const hostile = track(HOSTILE, {
      key: `music/${HOSTILE}.mp3`,
      title: HOSTILE,
      artist: HOSTILE,
      credit: HOSTILE,
    });
    const html = musicDialogMarkup(hostile, [HOSTILE]);
    expectNoRawHostile(html);
    expect(html).toContain(`data-dialog-title>${HOSTILE_ESCAPED}</h2>`);
    for (const field of ['title', 'artist', 'credit']) {
      expect(html).toContain(`data-field="${field}" value="${HOSTILE_ESCAPED}"`);
    }
    const audio = html.match(/<audio [^>]*>/)?.[0] ?? '';
    expect(audio).toContain(`/music/${HOSTILE_ESCAPED}.mp3"`);
    expect(html).toContain(`<code>music/${HOSTILE_ESCAPED}.mp3</code>`);
  });
});

describe('contagem de alterações da Música', () => {
  it('trocar o modo de reprodução conta como alteração; voltar zera', () => {
    const base = manifest();
    expect(musicChangeCount(base, manifest())).toBe(0);
    expect(musicChangeCount(base, manifest({ mode: 'shuffle' }))).toBe(1);
    expect(musicChangeCount(base, manifest({ mode: 'loop' }))).toBe(0);
  });

  it('modo e crédito somam', () => {
    const current = manifest({ mode: 'single' });
    current.items = { ...current.items, 'kawaii-8bit': { ...kawaii, credit: 'CC-BY' } };
    expect(musicChangeCount(manifest(), current)).toBe(2);
  });
});
