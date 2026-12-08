import { CUSTOM_SPARKLES, SITE_SPARKLES_PATH } from './fixtures/site-sparkles.mjs';
import { expect, test } from './fixtures/test';
import {
  readDraws,
  recordTrailDraws,
  samplePixels,
  sweepPointer,
  uniqueStarRadii,
} from './fixtures/trail-draws';

/**
 * #770 — a cor e o tamanho dos brilhinhos vêm do `site.json` (campo `sparkles`, editado no
 * `/admin/site`), em tempo de execução: o servidor do fixture passa a servir o documento com a
 * configuração do teste (`site-sparkles.mjs`) no mesmo build, sem deploy, e o rastro muda depois do
 * recarregamento. Uma configuração fora da regra cai no rosa misturado sem quebrar a página. Sem
 * configuração, o rosa misturado (o `pixel-trail-stars.spec.ts` confere).
 *
 * A troca vale para o servidor inteiro: esta spec é o projeto `site-sparkles` do
 * `playwright.config.ts`, em série e antes dos outros, e volta ao fixture no fim de cada teste.
 */

test.describe.configure({ mode: 'default' });

const CATALOG = 'http://localhost:4399';
const PINK = '#ffc6f7';

async function setSiteSparkles(on: '1' | 'invalid' | null): Promise<void> {
  const res = await fetch(`${CATALOG}${SITE_SPARKLES_PATH}${on ? `?on=${on}` : ''}`);
  expect(res.status, 'troca dos brilhinhos do fixture').toBe(204);
}

test.beforeEach(async ({ page }) => {
  await recordTrailDraws(page);
});

test.afterEach(async () => {
  await setSiteSparkles(null);
});

test.describe('brilhinhos do site.json em tempo de execução (#770)', () => {
  test('a configuração do documento troca a cor e o tamanho do rastro', async ({ page }) => {
    await setSiteSparkles('1');
    await page.goto('/');
    const layer = page.locator('#pixel-trail-layer');
    expect(JSON.parse((await layer.getAttribute('data-sparkles')) ?? 'null')).toEqual(
      CUSTOM_SPARKLES
    );

    await sweepPointer(page, 12);
    await expect
      .poll(async () => (await samplePixels(page, CUSTOM_SPARKLES.colors[0] as string)).visible)
      .toBeGreaterThan(0);
    expect((await samplePixels(page, CUSTOM_SPARKLES.colors[0] as string)).offColor).toBe(0);

    const draws = await readDraws(page);
    expect(draws.fills.length).toBeGreaterThan(0);
    for (const fill of draws.fills) {
      // A mesma estrela de quatro pontas, na cor do documento.
      expect(fill.vertices).toBe(8);
      expect(fill.color).toBe(CUSTOM_SPARKLES.colors[0]);
    }
    // Raio base 8, sem mistura: todas de 8 a 16 px (o padrão vai de 3 a 6, e 7,5 a 15).
    const radii = uniqueStarRadii(draws);
    expect(radii.length).toBeGreaterThanOrEqual(6);
    for (const radius of radii) {
      expect(radius).toBeGreaterThanOrEqual(8);
      expect(radius).toBeLessThanOrEqual(16);
    }

    // Sem a configuração, depois do recarregamento: o rosa misturado de novo.
    await setSiteSparkles(null);
    await page.reload();
    await expect(layer).not.toHaveAttribute('data-sparkles');
  });

  test('uma configuração fora da regra cai no rosa misturado, sem quebrar a página', async ({
    page,
  }) => {
    await setSiteSparkles('invalid');
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    // O schema descarta o campo na leitura: a camada nem recebe o valor.
    await expect(page.locator('#pixel-trail-layer')).not.toHaveAttribute('data-sparkles');

    await sweepPointer(page, 12);
    await expect.poll(async () => (await samplePixels(page, PINK)).visible).toBeGreaterThan(0);
    const draws = await readDraws(page);
    for (const fill of draws.fills) {
      expect(fill.color).toBe(PINK);
    }
    const radii = uniqueStarRadii(draws);
    expect(radii.every((r) => (r >= 3 && r <= 6) || (r >= 7.5 && r <= 15))).toBe(true);
    expect(radii.some((r) => r >= 7.5)).toBe(true);
  });
});
