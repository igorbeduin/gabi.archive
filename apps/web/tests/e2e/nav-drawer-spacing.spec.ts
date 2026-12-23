import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/test';

/**
 * #799: no menu da flor em linha, "Trabalhos" e "Selecionados" se sobrepunham e o vão até "Contato"
 * era maior que o dos outros itens (50 px contra 32 em 1512 × 860). O teste mede a tinta, e não a
 * caixa do link, que inclui o recuo da 2ª linha: o vão entre vizinhos e quantos pixels escuros as
 * duas palavras têm em comum.
 */

/** Diferença tolerada entre o maior e o menor vão, em px de tela. */
const MAX_SPREAD = 1;

/**
 * Tinta em comum tolerada, em fração da palavra com menos tinta: só o antialias onde a perna do "S"
 * de "Selected" toca o "W" de "Works" (até 0,5% com os valores aprovados).
 */
const MAX_SHARED_INK = 0.01;

const VIEWPORTS = [
  { width: 1200, height: 800 },
  { width: 1440, height: 900 },
  { width: 1512, height: 860 },
  { width: 1920, height: 1080 },
];

async function openDrawer(page: Page, path: string) {
  await page.goto(path);
  await page.locator('#nav-trigger').click();
  await expect(page.locator('#nav-drawer')).toHaveCSS('opacity', '1');
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({
    content: `
      /* O item atual fica 120% maior só no visual (#628): fora da medição do vão. */
      #nav-drawer .nav-drawer__link { transform: none !important; transition: none; }
      /* Fundo claro e liso atrás do menu: só a letra é escura. */
      main { visibility: hidden !important; }
    `,
  });
}

/** Vãos entre a tinta de itens vizinhos, em px de tela. */
function drawerGaps(page: Page) {
  return page.locator('.nav-drawer__link').evaluateAll((links) => {
    const inks = links.map((link) => {
      const boxes = [
        ...link.querySelectorAll(
          '.halo-title__fill .dynamic-title__pixel, .halo-title__fill .dynamic-title__display'
        ),
      ].map((span) => {
        const range = document.createRange();
        range.selectNodeContents(span);
        return range.getBoundingClientRect();
      });
      return {
        left: Math.min(...boxes.map((b) => b.left)),
        right: Math.max(...boxes.map((b) => b.right)),
      };
    });
    return inks.slice(1).map((ink, i) => ink.left - inks[i].right);
  });
}

/** Pixels de tinta em comum entre as duas palavras, cada uma fotografada sem a outra. */
async function sharedInk(page: Page) {
  const link = page.locator('.nav-drawer__link--stacked');
  const lines = link.locator(':scope > .halo-title');
  const box = await link.boundingBox();
  if (!box) {
    throw new Error('rótulo empilhado sem caixa');
  }
  const clip = { x: box.x - 10, y: box.y - 10, width: box.width + 20, height: box.height + 20 };
  const shots: string[] = [];
  for (const hidden of [1, 0]) {
    const other = lines.nth(hidden);
    await other.evaluate((el) => {
      (el as HTMLElement).style.visibility = 'hidden';
    });
    shots.push((await page.screenshot({ clip, animations: 'disabled' })).toString('base64'));
    await other.evaluate((el) => {
      (el as HTMLElement).style.visibility = '';
    });
  }
  return page.evaluate(async (pngs) => {
    const [a, b] = await Promise.all(
      pngs.map(async (png) => {
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const context = canvas.getContext('2d');
        if (!context) {
          throw new Error('canvas sem contexto 2d');
        }
        context.drawImage(img, 0, 0);
        return context.getImageData(0, 0, img.width, img.height).data;
      })
    );
    const dark = (d: Uint8ClampedArray, i: number) => d[i] + d[i + 1] + d[i + 2] < 200;
    let first = 0;
    let second = 0;
    let shared = 0;
    for (let i = 0; i < a.length; i += 4) {
      first += Number(dark(a, i));
      second += Number(dark(b, i));
      shared += Number(dark(a, i) && dark(b, i));
    }
    return { first, second, shared };
  }, shots);
}

test.describe('menu da flor em linha: "Trabalhos / Selecionados" (#799)', () => {
  test.skip(({ isMobile }) => isMobile, 'em coluna no celular (#889)');
  // A 1×, a tinta em comum são poucos pixels de antialias: a 2×, a fração fica mais estável.
  test.use({ deviceScaleFactor: 2 });

  for (const prefix of ['', '/en']) {
    for (const viewport of VIEWPORTS) {
      test(`${prefix}/archive em ${viewport.width}×${viewport.height}: mesmo vão e palavras separadas`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await openDrawer(page, `${prefix}/archive`);

        const gaps = await drawerGaps(page);
        const label = JSON.stringify(gaps.map((gap) => Number(gap.toFixed(1))));
        expect(gaps).toHaveLength(5);
        expect(Math.max(...gaps) - Math.min(...gaps), `vãos ${label}`).toBeLessThanOrEqual(
          MAX_SPREAD
        );

        const ink = await sharedInk(page);
        expect(ink.first, 'tinta da 1ª palavra').toBeGreaterThan(0);
        expect(ink.second, 'tinta da 2ª palavra').toBeGreaterThan(0);
        expect(
          ink.shared / Math.min(ink.first, ink.second),
          `tinta em comum ${JSON.stringify(ink)}`
        ).toBeLessThanOrEqual(MAX_SHARED_INK);
      });
    }
  }
});
