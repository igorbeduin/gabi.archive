// @vitest-environment node
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import ArchiveItem from '../../src/components/ui/ArchiveItem/ArchiveItem.astro';
import ResponsiveImage from '../../src/components/ui/ResponsiveImage/ResponsiveImage.astro';

/**
 * #41 — um `<source>` que dá 404 quebra a imagem em vez de cair no `<img>`.
 * Só os derivados declarados em `formats` podem virar `<source>`.
 */
let container: AstroContainer;

beforeAll(async () => {
  container = await AstroContainer.create();
});

function sources(html: string): string[] {
  return [...html.matchAll(/<source srcset="([^"]+)"/g)].map((match) => match[1]);
}

function imgSrc(html: string): string | undefined {
  return html.match(/<img src="([^"]+)"/)?.[1];
}

describe('ResponsiveImage formats', () => {
  const base = { src: 'https://media.test/archive/flor', alt: 'flor' };

  it('defaults to avif + webp (what the ingest generates)', async () => {
    const html = await container.renderToString(ResponsiveImage, { props: base });
    expect(sources(html)).toEqual([
      'https://media.test/archive/flor.avif',
      'https://media.test/archive/flor.webp',
    ]);
  });

  it('emits only the declared derivative', async () => {
    const html = await container.renderToString(ResponsiveImage, {
      props: { ...base, ext: 'jpg', formats: ['webp'] },
    });
    expect(sources(html)).toEqual(['https://media.test/archive/flor.webp']);
    expect(imgSrc(html)).toBe('https://media.test/archive/flor.jpg');
  });

  it('emits no <source> with an empty list, keeping a webp fallback', async () => {
    const html = await container.renderToString(ResponsiveImage, {
      props: { ...base, ext: 'webp', formats: [] },
    });
    expect(sources(html)).toEqual([]);
    expect(imgSrc(html)).toBe('https://media.test/archive/flor.webp');
  });
});

describe('cópias menores (#696)', () => {
  const base = { src: 'https://media.test/archive/flor', alt: 'flor', width: 1080, height: 1350 };
  const copies = [
    { src: 'https://media.test/archive/copias/flor-640.webp', width: 640 },
    { src: 'https://media.test/archive/copias/flor-320.webp', width: 320 },
  ];
  const copySet = (full: string) =>
    `https://media.test/archive/copias/flor-320.webp 320w, https://media.test/archive/copias/flor-640.webp 640w, ${full} 1080w`;
  const render = (props: Record<string, unknown>) =>
    container.renderToString(ResponsiveImage, { props: { ...base, ...props } });

  it('vêm antes do AVIF e do WebP inteiros, com sizes, e o resto não muda', async () => {
    const html = await render({ copies, sizes: '28.30dvh' });
    expect(sources(html)).toEqual([
      copySet('https://media.test/archive/flor.webp'),
      'https://media.test/archive/flor.avif',
      'https://media.test/archive/flor.webp',
    ]);
    expect(html).toMatch(/ 1080w" sizes="28\.30dvh" type="image\/webp" data-copies/);
    const without = await render({});
    expect(html.replace(/<source[^>]*data-copies[^>]*>/, '')).toBe(without);
  });

  it('sem WebP gravado, o candidato inteiro é o fallback, que existe', async () => {
    const jpg = await render({ copies, sizes: '10vw', ext: 'jpg', formats: ['avif'] });
    expect(sources(jpg)[0]).toBe(copySet('https://media.test/archive/flor.jpg'));
    const webp = await render({ copies, sizes: '10vw', ext: 'webp', formats: [] });
    expect(sources(webp)).toEqual([copySet('https://media.test/archive/flor.webp')]);
  });

  it('sem o campo, com a lista vazia ou sem sizes, o HTML é o mesmo, byte a byte', async () => {
    const without = await render({});
    expect(await render({ copies: [], sizes: '10vw' })).toBe(without);
    expect(await render({ copies: undefined, sizes: '10vw' })).toBe(without);
    expect(await render({ copies })).toBe(without);
  });

  it('a peça do Acervo leva o sizes da caixa dela, e o Lightbox continua no original', async () => {
    const item = { ...base, title: 'Flor', date: '2026', ext: 'png' as const };
    const html = await container.renderToString(ArchiveItem, { props: { ...item, copies } });
    // 4:5 enche a caixa: 35,37% da altura da tela × 4/5 no desktop, e 2 colunas no celular
    // (`<= 768 px`, #892: `50vw - 22px`). O `vh` é o fallback de quem não tem `dvh` (#793):
    // sem ele, o navegador descarta o `sizes` e cai em `100vw`.
    expect(html).toContain(
      'sizes="(max-width: 768px) calc(50.000vw - 22.00px), 28.30dvh, 28.30vh"'
    );
    const tall = await container.renderToString(ArchiveItem, {
      props: { ...item, copies, width: 1080, height: 1920 },
    });
    // 9:16 é limitada pela altura da caixa: 35,37% × 9/16 no desktop e 70,3125% da coluna no celular.
    expect(tall).toContain(
      'sizes="(max-width: 768px) calc(35.156vw - 15.47px), 19.90dvh, 19.90vh"'
    );
    const lightbox = [...html.matchAll(/data-archive-[a-z-]+="[^"]*"/g)].map(([attr]) => attr);
    expect(lightbox.some((attr) => attr.includes('flor"'))).toBe(true);
    expect(lightbox.join(' ')).not.toContain('copias');
    const without = await container.renderToString(ArchiveItem, { props: item });
    expect(html.replace(/<source[^>]*data-copies[^>]*>/, '')).toBe(without);
  });
});

describe('ArchiveItem formats', () => {
  const base = {
    src: 'https://media.test/archive/flor',
    alt: 'flor',
    title: 'Flor',
    date: '2026',
    ext: 'png' as const,
  };

  it('hands the lightbox an empty list instead of the default', async () => {
    const html = await container.renderToString(ArchiveItem, {
      props: { ...base, formats: [] },
    });
    // Atributo vazio: o lightbox lê "" e não cai no default `avif,webp`.
    expect(html).toMatch(/data-archive-formats(="")?[\s>]/);
    expect(html).not.toContain('data-archive-formats="avif');
    expect(sources(html)).toEqual([]);
  });

  it('passes the declared derivatives to the picture and the lightbox', async () => {
    const html = await container.renderToString(ArchiveItem, {
      props: { ...base, formats: ['webp'] },
    });
    expect(html).toContain('data-archive-formats="webp"');
    expect(sources(html)).toEqual(['https://media.test/archive/flor.webp']);
  });
});
