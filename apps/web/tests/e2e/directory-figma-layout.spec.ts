import type { Locator } from '@playwright/test';
import { expect, test } from './fixtures/test';

/**
 * Listas de Branding e Trabalhos como no Figma (#354). As medidas são as da issue, em px num
 * quadro de 1920 × 1080, com a tolerância de ~10 px do aceite, nas linhas que existem no Figma
 * e no banco do fixture (as três).
 */

const TOLERANCE = 10;

async function box(locator: Locator): Promise<{ x: number; y: number; right: number }> {
  const b = await locator.boundingBox();
  if (!b) {
    throw new Error('elemento sem caixa');
  }
  return { x: b.x, y: b.y, right: b.x + b.width };
}

function expectNear(actual: number, expected: number, label: string): void {
  expect(Math.abs(actual - expected), `${label}: ${actual} para ${expected}`).toBeLessThanOrEqual(
    TOLERANCE
  );
}

test.describe('Listas de Branding e Trabalhos como no Figma (#354)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'o quadro do Figma é o do desktop');
  });

  // Calibrado com a Aptos: com a Archivo Narrow (#351) as linhas ficam ~30 px mais curtas.
  // A #354 reajusta a tela com a fonte nova e tira este fixme:
  // https://github.com/igorbeduin/gabi.archive/issues/354
  test.fixme('Trabalhos: à esquerda a partir de (73, 594), linhas de ~140 px', async ({ page }) => {
    await page.goto('/trabalhos');
    const rows = page.locator('.directory .project-card__label');
    await expect(rows).toHaveCount(3);

    for (const [i, y] of [594, 739, 884].entries()) {
      const row = await box(rows.nth(i));
      expectNear(row.x, 73, `x da linha ${i + 1}`);
      expectNear(row.y, y, `y da linha ${i + 1}`);
    }
    // "01. Fylhas do Dragão" ocupa o bloco até x ~1034.
    expectNear((await box(rows.first())).right, 1034, 'fim da linha 1');

    // Um espaço depois do ponto do número: "01. F…", não "01.F…".
    const number = rows.first().locator('.project-card__number');
    expect(await number.evaluate((el) => el.textContent)).toBe('01. ');
    const gap = (await box(rows.first().locator('.project-card__title'))).x - (await box(number)).x;
    const dotOnly = await number.evaluate((el) => {
      const range = document.createRange();
      range.setStart(el.firstChild as Text, 0);
      range.setEnd(el.firstChild as Text, 3);
      return range.getBoundingClientRect().width;
    });
    expect(gap - dotOnly, 'espaço entre "01." e o título').toBeGreaterThan(20);
  });

  // Calibrado com a Aptos: com a Archivo Narrow (#351) as linhas ficam ~30 px mais curtas.
  // A #354 reajusta a tela com a fonte nova e tira este fixme:
  // https://github.com/igorbeduin/gabi.archive/issues/354
  // A #361 subiu a base da lista de y 1084 para ~988 (livra o botão "contato", ver
  // `directory-contact-clearance.spec.ts`): em 1920 × 1080 as linhas ficam em 498, 673 e 848.
  test.fixme('Branding: à direita em x 1850, a partir de y 594, linhas a cada ~175 px', async ({
    page,
  }) => {
    await page.goto('/branding');
    const rows = page.locator('.directory .project-card__label');
    await expect(rows).toHaveCount(3);

    for (const [i, y] of [594, 769, 944].entries()) {
      const row = await box(rows.nth(i));
      expectNear(row.right, 1850, `borda direita da linha ${i + 1}`);
      expectNear(row.y, y, `y da linha ${i + 1}`);
    }
    // "Leticila Piercer .02" ocupa o bloco a partir de x ~1000.
    expectNear((await box(rows.nth(1))).x, 1000, 'início da linha 2');
  });
});
