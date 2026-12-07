import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from './fixtures/test';

/**
 * #725: duas mídias lado a lado no case. No fixture, Catarine Camargo tem uma imagem e depois um
 * par (`pairWithNext`): uma imagem em retrato, 1080×1920 no catálogo (servida como PNG 9×16), ao lado
 * de uma quadrada, 1080×1080 (o PNG 8×8 do fixture). No computador, as duas ficam na mesma linha,
 * com a mesma altura, o vão do case entre elas (medido na página, entre os itens da coluna) e
 * margem lateral de 1,5 vão (`$showcase-pair-inset`); no celular, uma embaixo
 * da outra, na largura toda, com o mesmo vão.
 */

const PNG_9x16 = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'r2-image-9x16.png')
);

async function openPair(page: Page) {
  await page.route(/\/showcase\/catarine-camargo-01\.(jpg|webp|avif)$/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: PNG_9x16 })
  );
  await page.goto('/showcase/catarine-camargo');
  const pair = page.locator('.showcase-item--pair');
  await expect(pair).toHaveCount(1);
  await expect(page.locator('.showcase-layout__items > .showcase-item')).toHaveCount(2);
  const imgs = pair.locator('.showcase-media img');
  await expect(imgs).toHaveCount(2);
  await pair.scrollIntoViewIfNeeded();
  await expect
    .poll(() => imgs.evaluateAll((list) => list.every((img) => (img as HTMLImageElement).complete)))
    .toBe(true);
  return page.evaluate(() => {
    const layout = document.querySelector('.showcase-layout') as HTMLElement;
    const box = layout.getBoundingClientRect();
    // O vão de referência, medido na página: entre a mídia solta do topo e a linha do par.
    const [single, pair] = document.querySelectorAll('.showcase-layout__items > .showcase-item');
    const gap = pair.getBoundingClientRect().top - single.getBoundingClientRect().bottom;
    const media = [...document.querySelectorAll('.showcase-item--pair > .showcase-media')].map(
      (el) => {
        const img = el.querySelector('img') as HTMLImageElement;
        const r = img.getBoundingClientRect();
        return {
          left: r.left - box.left,
          top: r.top,
          width: r.width,
          height: r.height,
          natural: img.naturalWidth / img.naturalHeight,
        };
      }
    );
    return { clientWidth: layout.clientWidth, gap, media };
  });
}

test.describe('Showcase: duas mídias lado a lado (#725)', () => {
  test('no computador (1440×900): mesma linha, mesma altura, vão do case entre as duas', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const { clientWidth, gap, media } = await openPair(page);
    const [a, b] = media;
    expect(gap).toBeGreaterThan(0);
    expect(a.natural).toBeCloseTo(9 / 16, 2);
    expect(b.natural).toBe(1);
    // Lado a lado, no mesmo topo e com a mesma altura: nada cortado, cada uma na própria proporção.
    expect(Math.abs(a.top - b.top)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.height - b.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.height - a.width / a.natural)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.height - b.width / b.natural)).toBeLessThanOrEqual(1);
    // O vão entre as duas é o do case; as margens laterais, 1,5 vão.
    expect(Math.abs(b.left - (a.left + a.width) - gap)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.left - gap * 1.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(clientWidth - (b.left + b.width) - gap * 1.5)).toBeLessThanOrEqual(1);
  });

  test('no celular (390×844): uma embaixo da outra, na largura toda', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { clientWidth, gap, media } = await openPair(page);
    const [a, b] = media;
    for (const [i, item] of media.entries()) {
      expect(Math.abs(item.left), `media ${i} left`).toBeLessThanOrEqual(1);
      expect(Math.abs(item.width - clientWidth), `media ${i} width`).toBeLessThanOrEqual(1);
      expect(
        Math.abs(item.height - item.width / item.natural),
        `media ${i} height`
      ).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(b.top - (a.top + a.height) - gap)).toBeLessThanOrEqual(1);
  });
});
