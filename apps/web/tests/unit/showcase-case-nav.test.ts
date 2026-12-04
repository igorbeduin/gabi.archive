// @vitest-environment node
import type { DirectoryEntry } from '@gabi/catalog';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import ShowcaseCaseNav from '../../src/components/pages-content/Showcase/components/ShowcaseCaseNav.astro';

/**
 * Navegação do fim do case (#724): o componente só desenha a lista que a página leu. O E2E
 * `showcase-case-nav.spec.ts` cobre os casos do fixture (o case sempre está na própria lista); aqui
 * ficam os que o fixture não tem.
 */

let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

const entry = (slug: string, title: string): DirectoryEntry => ({
  slug,
  title,
  videoSrc: `https://media.example/hover/${slug}.jpg`,
});

const BRANDING = [
  entry('langart', 'Langart'),
  entry('leticia-piercer', 'Leticila Piercer'),
  entry('catarine-camargo', 'Catarine Camargo'),
];

function render(slug: string, entries: DirectoryEntry[], locale: 'pt' | 'en' = 'pt') {
  return container.renderToString(ShowcaseCaseNav, {
    props: { caseData: { slug, category: 'branding' }, entries },
    // Só o idioma: o componente não lê o banco (a página lê a lista).
    locals: { locale } as unknown as App.Locals,
  });
}

describe('ShowcaseCaseNav (#724)', () => {
  it('o case atual é um span com aria-current; os outros, links', async () => {
    const html = await render('leticia-piercer', BRANDING);
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/<span[^>]*aria-current="page"[^>]*>[\s\S]*?Leticila Piercer/);
    expect(html).not.toContain('href="/showcase/leticia-piercer"');
    expect(html).toContain('href="/showcase/langart"');
    expect(html).toContain('href="/showcase/catarine-camargo"');
  });

  it('um case fora da lista da própria categoria mostra a lista sem item atual', async () => {
    const html = await render('fora-da-lista', BRANDING, 'en');
    expect(html).toContain('aria-label="Branding cases"');
    expect(html).not.toContain('aria-current');
    for (const { slug } of BRANDING) {
      expect(html).toContain(`href="/en/showcase/${slug}"`);
    }
  });

  it('sem outro case na lista, não há navegação', async () => {
    expect(await render('langart', [BRANDING[0]])).not.toContain('<nav');
    expect(await render('langart', [])).not.toContain('<nav');
  });
});
