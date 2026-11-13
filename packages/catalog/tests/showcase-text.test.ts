import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  isShowcaseMedia,
  isVisibleShowcaseItem,
  localizeDocument,
  mediaObjectKeys,
  parseShowcaseCase,
  SHOWCASE_TEXT_MAX_LENGTH,
  SHOWCASE_TEXT_TITLE_MAX_LENGTH,
  type ShowcaseItem,
  type ShowcaseMediaItem,
  ShowcaseTextItemSchema,
} from '../src/index';
import { withSavedTexts } from '../src/ingest/plan-projects.ts';
import { migrateLocaleDocument } from '../src/migrate-locales.ts';

/** Blocos de texto entre as mídias do case (#348, ADR 017). */

const image = (src: string): ShowcaseMediaItem => ({
  type: 'image',
  src,
  alt: src,
  fullWidth: true,
});

const base = {
  title: 'A Leste',
  slug: 'a-leste',
  category: 'trabalhos',
  description: 'Só SEO',
  videoPreview: 'hover/a-leste.jpg',
};

describe('item de texto no case (#348)', () => {
  it('aceita texto entre as mídias, com título opcional e PT/EN', () => {
    const parsed = parseShowcaseCase({
      ...base,
      media: [
        image('showcase/a-leste-01.jpg'),
        { type: 'text', text: { pt: 'Texto 1', en: 'Text 1' } },
        image('showcase/a-leste-02.jpg'),
        { type: 'text', title: 'FICHA TÉCNICA', text: 'Direção: Gabi' },
      ],
    });
    expect(parsed.media.map((item) => item.type)).toEqual(['image', 'text', 'image', 'text']);
    expect(parsed.media.filter(isShowcaseMedia)).toHaveLength(2);
  });

  it('documento sem bloco de texto continua válido', () => {
    const doc = JSON.parse(
      readFileSync(new URL('../db/showcase/leticia-piercer.json', import.meta.url), 'utf8')
    );
    expect(() => parseShowcaseCase(doc)).not.toThrow();
  });

  it('recusa bloco de texto sem texto ou com chave de mídia', () => {
    expect(() => parseShowcaseCase({ ...base, media: [{ type: 'text' }] })).toThrow();
    expect(() => parseShowcaseCase({ ...base, media: [{ type: 'text', text: 1 }] })).toThrow();
    // Tipo desconhecido não cai em nenhum dos dois formatos.
    expect(() =>
      parseShowcaseCase({ ...base, media: [{ type: 'audio', src: 'x/y.mp3', alt: 'x' }] })
    ).toThrow();
  });

  it('localiza título e texto do bloco (EN vazio cai no PT)', () => {
    const doc = parseShowcaseCase({
      ...base,
      media: [{ type: 'text', title: { pt: 'FICHA', en: 'CREDITS' }, text: { pt: 'Olá', en: '' } }],
    });
    const en = localizeDocument(doc, 'en');
    expect(en.media[0]).toEqual({ type: 'text', title: 'CREDITS', text: 'Olá' });
  });

  it('a migração de idiomas converte título e texto do bloco', () => {
    const result = migrateLocaleDocument(
      { kind: 'showcase', path: 'showcase/a-leste.json' },
      { ...base, media: [{ type: 'text', title: 'FICHA', text: 'Olá' }] }
    );
    expect((result.data as { media: unknown[] }).media[0]).toEqual({
      type: 'text',
      title: { pt: 'FICHA' },
      text: { pt: 'Olá' },
    });
  });

  it('bloco de texto não pede objeto de mídia ao bucket', () => {
    const doc = parseShowcaseCase({
      ...base,
      media: [image('showcase/a-leste-01.jpg'), { type: 'text', text: 'Olá' }],
    });
    const withoutText = parseShowcaseCase({ ...doc, media: [image('showcase/a-leste-01.jpg')] });
    expect([...mediaObjectKeys({ cases: [doc] })].sort()).toEqual(
      [...mediaObjectKeys({ cases: [withoutText] })].sort()
    );
    expect([...mediaObjectKeys({ cases: [doc] })]).not.toContain(undefined);
  });

  it('bloco vira seção com texto ou título; vazio, não', () => {
    expect(isVisibleShowcaseItem({ type: 'text', text: '  ' })).toBe(false);
    expect(isVisibleShowcaseItem({ type: 'text', text: '', title: 'FICHA TÉCNICA' })).toBe(true);
    expect(isVisibleShowcaseItem({ type: 'text', text: 'Olá' })).toBe(true);
    expect(isVisibleShowcaseItem({ type: 'image' })).toBe(true);
  });
});

describe('ingest preserva os blocos de texto do admin (#348)', () => {
  const text = (pt: string): ShowcaseItem => ({ type: 'text', text: pt });

  it('devolve cada bloco depois da mesma mídia; o do começo continua no começo', () => {
    const saved: ShowcaseItem[] = [
      text('antes'),
      image('showcase/x-01.jpg'),
      text('depois da 1'),
      image('showcase/x-02.jpg'),
      image('showcase/x-03.jpg'),
      text('fim'),
    ];
    const media = [
      image('showcase/x-01.jpg'),
      image('showcase/x-02.jpg'),
      image('showcase/x-03.jpg'),
    ];
    expect(
      withSavedTexts(media, saved).map((item) => (item.type === 'text' ? item.text : item.src))
    ).toEqual([
      'antes',
      'showcase/x-01.jpg',
      'depois da 1',
      'showcase/x-02.jpg',
      'showcase/x-03.jpg',
      'fim',
    ]);
  });

  it('bloco cuja mídia saiu vai para o fim; sem blocos, a lista é a mesma', () => {
    const media = [image('showcase/x-01.jpg')];
    const saved: ShowcaseItem[] = [image('showcase/x-09.jpg'), text('órfão')];
    expect(withSavedTexts(media, saved).at(-1)).toEqual(text('órfão'));
    expect(withSavedTexts(media, undefined)).toBe(media);
    expect(withSavedTexts(media, [image('showcase/x-01.jpg')])).toBe(media);
  });
});

describe('limites do bloco de texto (#369)', () => {
  const text = (length: number) => 'a'.repeat(length);

  it('3.000 caracteres no texto e 120 no título, em cada idioma', () => {
    expect(SHOWCASE_TEXT_MAX_LENGTH).toBe(3000);
    expect(SHOWCASE_TEXT_TITLE_MAX_LENGTH).toBe(120);
  });

  it('aceita texto e título no limite, em PT e EN', () => {
    const atText = text(SHOWCASE_TEXT_MAX_LENGTH);
    const atTitle = text(SHOWCASE_TEXT_TITLE_MAX_LENGTH);
    for (const block of [
      { type: 'text', title: atTitle, text: atText },
      { type: 'text', title: { pt: atTitle, en: atTitle }, text: { pt: atText, en: atText } },
    ]) {
      expect(ShowcaseTextItemSchema.safeParse(block).success).toBe(true);
    }
  });

  it('recusa texto ou título um caractere acima do limite, em qualquer idioma', () => {
    const overText = text(SHOWCASE_TEXT_MAX_LENGTH + 1);
    const overTitle = text(SHOWCASE_TEXT_TITLE_MAX_LENGTH + 1);
    for (const block of [
      { type: 'text', text: overText },
      { type: 'text', text: { pt: 'ok', en: overText } },
      { type: 'text', title: overTitle, text: 'ok' },
      { type: 'text', title: { pt: 'ok', en: overTitle }, text: 'ok' },
    ]) {
      expect(ShowcaseTextItemSchema.safeParse(block).success).toBe(false);
    }
  });

  it('o case inteiro não passa com um bloco acima do limite', () => {
    expect(() =>
      parseShowcaseCase({
        ...base,
        media: [{ type: 'text', text: text(SHOWCASE_TEXT_MAX_LENGTH + 1) }],
      })
    ).toThrow();
  });
});
