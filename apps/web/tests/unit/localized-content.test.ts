// @vitest-environment node
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Locale, parseSiteConfig } from '@gabi/catalog';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import About from '../../src/components/pages-content/About/About.astro';
import Layout from '../../src/layouts/Layout.astro';

/**
 * #71 / ADR 013 — as páginas leem o banco no idioma da requisição
 * (`Astro.locals.locale`): `{ pt, en }` vira o texto do idioma, e o valor
 * antigo (só string) continua sendo o português.
 */
const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');
const stored = JSON.parse(readFileSync(join(DB_DIR, 'site.json'), 'utf8'));

const bilingual = parseSiteConfig({
  ...stored,
  site: {
    ...stored.site,
    description: { pt: 'Portfólio digital de Gabi', en: "Gabi's digital portfolio" },
  },
  about: {
    ...stored.about,
    manifesto: [
      { kind: 'paragraph', lines: { pt: ['Meu trabalho é um mix'], en: ['My work is a mix'] } },
    ],
    footer: { location: { pt: 'Brasília, Brasil', en: 'Brasília, Brazil' }, role: 'Designer' },
  },
});

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

/** `site.json` by prop, as the page passes it (#742); only the locale comes from `App.Locals`. */
function render(site: unknown, locale: Locale) {
  return { props: { site }, locals: { locale } as unknown as App.Locals };
}

describe('/about reads site.json in the request locale', () => {
  it('renders English where the document has it', async () => {
    const html = await container.renderToString(About, render(bilingual, 'en'));
    expect(html).toContain('My work is a mix');
    expect(html).toContain('Brasília, Brazil');
    expect(html).not.toContain('Meu trabalho é um mix');
  });

  it('renders Portuguese by default', async () => {
    const html = await container.renderToString(About, render(bilingual, 'pt'));
    expect(html).toContain('Meu trabalho é um mix');
    expect(html).toContain('Brasília, Brasil');
    expect(html).not.toContain('My work is a mix');
  });

  it('still renders a document written before #71', async () => {
    const html = await container.renderToString(About, render(parseSiteConfig(stored), 'en'));
    expect(html).toContain(stored.about.manifesto[0].lines[0]);
  });
});

describe('/about marks the text that falls back to Portuguese (#758)', () => {
  it('gives lang="pt-BR" only to what has no English', async () => {
    const html = await container.renderToString(About, render(bilingual, 'en'));
    // Manifesto e local traduzidos: sem `lang` próprio; o papel do rodapé (só PT) e os clientes
    // antigos (string) caem no PT.
    expect(html).toMatch(
      /<p class="about-panel__block"[^>]*>\s*<span class="about-panel__line"[^>]*>My work/
    );
    expect(html).not.toMatch(/<p class="about-panel__block"[^>]*lang=/);
    expect(html).toMatch(/<span[^>]*>Brasília, Brazil<\/span>/);
    expect(html).not.toMatch(/<span[^>]*lang="pt-BR"[^>]*>Brasília, Brazil/);
    expect(html).toMatch(/<span[^>]*lang="pt-BR"[^>]*>Designer<\/span>/);
    expect(html).toMatch(new RegExp(`<li[^>]*lang="pt-BR"[^>]*>${stored.about.clients[0]}</li>`));
  });

  it('adds no lang in Portuguese', async () => {
    const html = await container.renderToString(About, render(bilingual, 'pt'));
    expect(html).not.toContain('lang="pt-BR"');
  });
});

describe('SeoHead gets site.json in the request locale', () => {
  it('uses the English default description', async () => {
    const withSite = await AstroContainer.create({ astroConfig: { site: 'https://gabi.test' } });
    const html = await withSite.renderToString(Layout, {
      props: { title: 'About', site: bilingual },
      locals: { locale: 'en' } as unknown as App.Locals,
      request: new Request('https://gabi.test/about'),
    });
    expect(html).toContain(`<meta name="description" content="Gabi's digital portfolio"`);
  });
});
