import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, R2_MEDIA_HOST, R2_PUBLIC, test } from './fixtures/test';

/**
 * Entrega dos estáticos (#546): o cache de `/images` e `/fonts` no `_headers` do `dist` e nos
 * cabeçalhos que o Worker local responde, as imagens da Home no tamanho exibido (1x e 2x) e o
 * `preconnect` ao R2 só onde a página pede mídia do R2 na carga.
 */

const CLIENT_DIR = join(import.meta.dirname, '../../dist/client');
const MODERATE_CACHE = 'public, max-age=86400, stale-while-revalidate=604800';
const IMMUTABLE_CACHE = 'public, max-age=31536000, immutable';

/** Regras do `_headers`: padrão → valor do Cache-Control. */
function cacheRules(text: string): Map<string, string> {
  const rules = new Map<string, string>();
  let pattern = '';
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) {
      continue;
    }
    if (!/^\s/.test(line)) {
      pattern = line.trim();
      continue;
    }
    const match = /^\s+cache-control:\s*(.+)$/i.exec(line);
    if (match) {
      rules.set(pattern, match[1].trim());
    }
  }
  return rules;
}

test.describe('cache dos estáticos (#546)', () => {
  // Só o projeto `chromium`: o `browserName` do "Mobile Chrome" também é `chromium`.
  test.beforeEach(() => {
    test.skip(
      test.info().project.name !== 'chromium',
      'arquivo e cabeçalhos não dependem do navegador'
    );
  });

  test('o _headers do dist tem /_astro imutável e /images e /fonts moderados', () => {
    const rules = cacheRules(readFileSync(join(CLIENT_DIR, '_headers'), 'utf8'));
    expect(rules.get('/_astro/*')).toBe(IMMUTABLE_CACHE);
    expect(rules.get('/images/*')).toBe(MODERATE_CACHE);
    expect(rules.get('/fonts/*')).toBe(MODERATE_CACHE);
  });

  test('o Worker local responde com essas regras', async ({ request }) => {
    const astroAsset = readdirSync(join(CLIENT_DIR, '_astro')).find((name) => name.endsWith('.js'));
    expect(astroAsset).toBeTruthy();
    for (const [path, expected] of [
      ['/images/chaveiro-540.webp', MODERATE_CACHE],
      ['/images/og-home-2026-12-15.jpg', MODERATE_CACHE],
      ['/fonts/pfpixelscript.woff2', MODERATE_CACHE],
      [`/_astro/${astroAsset}`, IMMUTABLE_CACHE],
    ]) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['cache-control'], path).toBe(expected);
    }
  });
});

test.describe('preconnect ao R2 só onde a carga pede mídia do R2 (#546)', () => {
  test.beforeEach(() => {
    test.skip(test.info().project.name !== 'chromium', 'o HTML não depende do navegador');
  });

  const preconnectToR2 = `link[rel="preconnect"][href*="${R2_MEDIA_HOST}"]`;

  for (const path of ['/', '/en', '/about', '/contato']) {
    test(`${path} não abre conexão com o R2 nem pede nada a ele`, async ({ page }) => {
      const r2Requests: string[] = [];
      page.on('request', (req) => {
        if (R2_PUBLIC.test(req.url())) {
          r2Requests.push(req.url());
        }
      });
      await page.goto(path, { waitUntil: 'load' });
      await expect(page.locator(preconnectToR2)).toHaveCount(0);
      expect(r2Requests).toEqual([]);
    });
  }

  for (const path of ['/archive', '/branding', '/trabalhos', '/colagens', '/en/archive']) {
    test(`${path} mantém o preconnect`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator(preconnectToR2)).toHaveCount(1);
    });
  }
});

/**
 * Imagens da lista da #546: a largura no layout (px de desenho, sem a escala da Home) e a do
 * original (teto do 2x). A largura no layout não pode mudar com o `srcset`: com `fit-content` em
 * volta, a largura intrínseca da imagem passa a ser o `sizes`.
 */
type HomeImage = {
  name: string;
  selector: string;
  layout: number;
  mobileLayout?: number;
  original: number;
};

const HOME_IMAGES: readonly HomeImage[] = [
  { name: 'pérolas', selector: '.collage__g-img img', layout: 334, original: 696 },
  { name: 'chaveiro', selector: 'img[data-home-chaveiro]', layout: 540, original: 1080 },
  { name: 'estrelinha', selector: '.collage__star--right-gif img', layout: 586, original: 1080 },
  // As estrelas dos rótulos DESIGNER e ARTISTA (#706), com o 2x de cada uma como teto.
  {
    name: 'estrela do DESIGNER',
    selector: '.collage__text--designer .starred-label__star',
    layout: 79,
    original: 160,
  },
  {
    name: 'estrela do ARTISTA',
    selector: '.collage__text--artista .starred-label__star',
    layout: 73,
    original: 146,
  },
  {
    name: 'flor do menu',
    selector: '#nav-trigger img',
    layout: 120,
    mobileLayout: 80,
    original: 512,
  },
];

const SCREENS = [
  { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 },
  { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 },
  { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  // O celular do Lighthouse (412 × 823, DPR 1,75), sem o `isMobile` (só a densidade importa aqui).
  { viewport: { width: 412, height: 823 }, deviceScaleFactor: 1.75 },
];

for (const screen of SCREENS) {
  const label = `${screen.viewport.width}×${screen.viewport.height} DPR ${screen.deviceScaleFactor}`;
  test.describe(`imagens da Home no tamanho exibido, ${label} (#546)`, () => {
    test.use(screen);

    test('WebP nunca maior que o exibido e nunca menor que a tela', async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name !== 'chromium',
        'a escolha do srcset é a mesma conta nos navegadores'
      );
      await page.goto('/');
      // A escala de apresentação (#330) entra depois do primeiro layout.
      await expect
        .poll(() =>
          page
            .locator('[data-home-sections]')
            .evaluate((el) => (el as HTMLElement).style.getPropertyValue('--home-scale'))
        )
        .not.toBe('');

      for (const image of HOME_IMAGES) {
        const img = page.locator(image.selector).first();
        await expect
          .poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth), {
            message: image.name,
          })
          .toBeGreaterThan(0);
        const info = await img.evaluate(async (el) => {
          const node = el as HTMLImageElement;
          const shell = node.closest<HTMLElement>('[data-home-sections]');
          // A peça na tela no maior dos dois estados (#705): a abertura, com a escala dela por cima
          // da do menu (`--home-scale`) e, no celular retrato (#894), `--home-portrait-scale`.
          const readVar = (name: string) => {
            const parsed = Number.parseFloat(shell?.style.getPropertyValue(name) ?? '');
            return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
          };
          const scale =
            readVar('--home-scale') *
            readVar('--home-opening-scale') *
            (node.closest('[data-home-collage-stage]') ? readVar('--home-portrait-scale') : 1);
          // Com `srcset` por largura, o `naturalWidth` vem dividido pela densidade escolhida: a
          // largura do arquivo é a de uma cópia sem `srcset`.
          const file = new Image();
          file.src = node.currentSrc;
          await file.decode();
          return {
            src: node.currentSrc,
            candidates: [...node.srcset.matchAll(/ (\d+)w/g)].map((m) => Number(m[1])),
            natural: file.naturalWidth,
            layout: node.offsetWidth,
            scale: Number.isFinite(scale) && scale > 0 ? scale : 1,
          };
        });
        const dpr = screen.deviceScaleFactor;
        expect(info.src, image.name).toMatch(/\/images\/[\w-]+\.webp$/);
        const expectedLayout =
          screen.viewport.width <= 768 ? (image.mobileLayout ?? image.layout) : image.layout;
        expect(
          Math.abs(info.layout - expectedLayout),
          `${image.name}: largura no layout`
        ).toBeLessThanOrEqual(1);
        // Nem maior que o necessário para a tela: o menor candidato do `srcset` que cobre a peça
        // na tela (layout × escala da Home × DPR), ou o maior, se nenhum cobre. Um `sizes` em px
        // de desenho faria o celular, onde a Home encolhe, baixar o 2x.
        const onScreen = info.layout * info.scale * dpr;
        const candidates = [...info.candidates].sort((a, b) => a - b);
        const enough =
          candidates.find((width) => width >= onScreen * 0.99) ?? candidates[candidates.length - 1];
        // Não maior que o exibido: largura do layout × DPR (ou o menor candidato que cobre a peça,
        // ex.: a flor 80 px no celular em DPR 1,75 precisa de 140 px e o menor candidato acima de
        // 120w é o 240w), com 1% de folga para o arredondamento das variantes.
        expect(info.natural, `${image.name}: ${info.src}`).toBeLessThanOrEqual(
          Math.max(Math.ceil(info.layout * Math.ceil(dpr) * 1.01), enough)
        );
        expect(info.natural, `${image.name}: ${info.src} (tela ${onScreen.toFixed(0)} px)`).toBe(
          enough
        );
        // Nem menor que a tela (com a escala da Home), salvo quando nem o original chega lá.
        expect(info.natural, `${image.name}: ${info.src}`).toBeGreaterThanOrEqual(
          Math.floor(Math.min(onScreen, image.original) * 0.99)
        );
      }
    });
  });
}
