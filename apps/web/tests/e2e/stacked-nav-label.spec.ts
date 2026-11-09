import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures/test';

/**
 * Rótulo empilhado "Trabalhos / Selecionados" (#264), na Home e no menu da flor.
 *
 * As duas linhas se sobrepõem de propósito (os halos se encostam, sem faixa branca), e o halo
 * dos ascendentes de "Selecionados" ("S", "l", "d") sobe até a base de "Trabalhos". Com a 2ª
 * linha inteira acima da 1ª, esse halo comia o "r"; com a 1ª acima, o halo dela comeria o topo
 * do "S". O teste mede por pixel: a tinta (pixels escuros) de cada linha, com a outra linha
 * escondida, tem de continuar escura com as duas visíveis.
 */

/** Pixels perdidos tolerados (antialias). Antes da correção, a 2×: 14 a 124, conforme a largura. */
const MAX_LOST = 3;

/** Escuro = tinta do texto (#1a1a1a e afins); halo verde, branco e fundo ficam bem acima. */
const DARK = 200;

async function settle(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  // O raio do halo vem do halo-title.ts, que mede a fonte depois do load.
  await page.waitForTimeout(600);
}

/**
 * Quantos pixels de tinta de `line` somem quando `other` aparece. As duas capturas são da caixa
 * da tinta de `line`, uma com `other` escondida e outra com as duas linhas.
 */
async function lostInk(page: Page, line: Locator, other: Locator): Promise<number> {
  const fill = line.locator('.halo-title__fill');
  const box = await fill.boundingBox();
  if (!box) {
    throw new Error('linha sem caixa');
  }
  const clip = { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 };
  const withBoth = (await page.screenshot({ clip })).toString('base64');
  await other.evaluate((el) => {
    (el as HTMLElement).style.visibility = 'hidden';
  });
  const alone = (await page.screenshot({ clip })).toString('base64');
  await other.evaluate((el) => {
    (el as HTMLElement).style.visibility = '';
  });

  return page.evaluate(
    async ({ alone, withBoth, dark }) => {
      const pixels = async (png: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('canvas sem contexto 2d');
        }
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      };
      const a = await pixels(alone);
      const b = await pixels(withBoth);
      let lost = 0;
      for (let i = 0; i < a.length; i += 4) {
        const inkAlone = a[i] + a[i + 1] + a[i + 2] < dark;
        const inkBoth = b[i] + b[i + 1] + b[i + 2] < dark;
        if (inkAlone && !inkBoth) {
          lost++;
        }
      }
      return lost;
    },
    { alone, withBoth, dark: DARK }
  );
}

/** As duas linhas mantêm a tinta inteira, nos dois sentidos. */
async function expectBothLinesIntact(page: Page, link: Locator, secondLine: string) {
  const first = link.locator(':scope > .halo-title').first();
  const second = link.locator(secondLine);
  expect(await lostInk(page, first, second), 'tinta de "Trabalhos" coberta').toBeLessThanOrEqual(
    MAX_LOST
  );
  expect(await lostInk(page, second, first), 'tinta de "Selecionados" coberta').toBeLessThanOrEqual(
    MAX_LOST
  );
}

test.describe('Trabalhos / Selecionados: halo não cobre a outra linha (#264)', () => {
  // A 1×, a perda em 1280px (o "r") fica em 3 ou 4 pixels, perto da tolerância.
  test.use({ deviceScaleFactor: 2 });

  for (const width of [1024, 1280]) {
    test(`Home, ${width}px: as duas linhas ficam inteiras`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'largura de desktop');
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      await settle(page);
      const link = page.locator('.collage__nav-trabalhos');
      await link.scrollIntoViewIfNeeded();
      await expectBothLinesIntact(page, link, '.collage__nav-trabalhos-stacked');
    });

    test(`menu da flor, ${width}px: as duas linhas ficam inteiras`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'largura de desktop');
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/about');
      await page.locator('#nav-trigger').click();
      await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);
      await settle(page);
      await expectBothLinesIntact(
        page,
        page.locator('.nav-drawer__link--stacked'),
        '.nav-drawer__trabalhos-stacked'
      );
    });
  }

  test('Home no celular: as duas linhas ficam inteiras', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'só no projeto mobile');
    await page.goto('/');
    await settle(page);
    const link = page.locator('.collage__nav-trabalhos');
    await link.scrollIntoViewIfNeeded();
    await expectBothLinesIntact(page, link, '.collage__nav-trabalhos-stacked');
  });

  test('Home no hover: as duas linhas sobem e continuam inteiras', async ({ page, isMobile }) => {
    test.skip(isMobile, 'hover de mouse');
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto('/');
    await settle(page);
    const link = page.locator('.collage__nav-trabalhos');
    await link.scrollIntoViewIfNeeded();
    const fills = link.locator('.halo-title__fill');
    const restY = await fills.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));

    await link.hover();
    // O ghost tracejado aparece no hover e não é tinta do texto: fora da medição.
    await page.addStyleTag({ content: '.halo-title__ghost { visibility: hidden !important; }' });
    await page.waitForTimeout(400);

    const hoverY = await fills.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
    for (const [i, y] of hoverY.entries()) {
      expect(y, `linha ${i + 1} sobe no hover`).toBeLessThan(restY[i] - 1);
    }
    await expectBothLinesIntact(page, link, '.collage__nav-trabalhos-stacked');
  });
});
