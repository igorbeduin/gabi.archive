// @vitest-environment node
import {
  localeFallbacks,
  localizeDocument,
  parseShowcaseCase,
  SHOWCASE_LOCALIZED_PATHS,
} from '@gabi/catalog';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import ShowcaseMedia from '../../src/components/pages-content/Showcase/components/ShowcaseMedia.astro';

/**
 * #758: o `ShowcaseMedia` acha o fallback de um bloco de texto pelo índice do item na lista `media`
 * do banco, não pelo índice depois de filtrar os itens que não aparecem. Aqui o bloco vazio do
 * começo some da página: o bloco só em PT é o 2º visível, mas `media.2.text` no banco.
 */

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

const stored = parseShowcaseCase({
  title: { pt: 'Caso', en: 'Case' },
  slug: 'caso',
  category: 'trabalhos',
  media: [
    { type: 'text', text: '' },
    { type: 'image', src: 'showcase/caso-01.jpg', width: 10, height: 10 },
    { type: 'text', text: { pt: 'Só em português.' } },
    { type: 'text', text: { pt: 'Traduzido.', en: 'Translated.' } },
  ],
});

function render(locale: 'pt' | 'en') {
  const caseData = localizeDocument(stored, locale);
  return container.renderToString(ShowcaseMedia, {
    props: {
      media: caseData.media,
      title: caseData.title,
      fallbacks: localeFallbacks(stored, locale, SHOWCASE_LOCALIZED_PATHS),
    },
    locals: { locale } as unknown as App.Locals,
  });
}

describe('ShowcaseMedia: lang do bloco que caiu no PT (#758)', () => {
  it('marca só o bloco só em PT, pelo índice do banco', async () => {
    const html = await render('en');
    expect(html.match(/lang="pt-BR"/g)).toHaveLength(1);
    expect(html).toMatch(/<p[^>]*lang="pt-BR"[^>]*>Só em português\.<\/p>/);
    expect(html).toMatch(/<p class="showcase-text__paragraph"[^>]*>Translated\.<\/p>/);
    expect(html).not.toMatch(/lang="pt-BR"[^>]*>Translated/);
  });

  it('não marca nada em PT', async () => {
    expect(await render('pt')).not.toContain('lang=');
  });
});
