import type { Locator, Page } from '@playwright/test';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #361 — o botão "contato" do canto inferior direito (#266) não cobre nenhuma linha das listas de
 * Branding e Trabalhos no layout do Figma (#354). O fixture tem contatos, então o botão aparece.
 * Com 3 cases (o fixture) e com 5 (duas linhas a mais, clonadas no DOM: a lista é só CSS), em
 * 1920 × 1080 e em telas menores, em que o quadro do Figma encolhe e o botão não.
 */

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const b = await locator.boundingBox();
  if (!b) {
    throw new Error('elemento sem caixa');
  }
  return b;
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Acrescenta cópias da última linha até a lista ter `count` linhas. */
async function growList(page: Page, count: number): Promise<void> {
  await page.locator('.directory').evaluate((list, n) => {
    const rows = list.querySelectorAll(':scope > .video-hover-trigger');
    const last = rows[rows.length - 1];
    for (let i = rows.length; i < n; i++) {
      list.appendChild(last.cloneNode(true));
    }
  }, count);
}

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
];

test.describe('Listas de Branding e Trabalhos livres do botão "contato" (#361)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'o layout do Figma é o do desktop');
  });

  for (const path of ['/branding', '/trabalhos']) {
    for (const viewport of VIEWPORTS) {
      for (const count of [3, 5]) {
        test(`${path} em ${viewport.width} × ${viewport.height} com ${count} cases`, async ({
          page,
        }) => {
          await page.setViewportSize(viewport);
          await page.goto(path);
          // Mede com a Archivo Narrow carregada: com a fonte de reserva a caixa do texto muda.
          await settlePage(page);
          const toggle = page.locator('[data-contact-toggle]');
          await expect(toggle).toBeVisible();

          const rows = page.locator('.directory > .video-hover-trigger');
          await expect(rows).toHaveCount(3);
          await growList(page, count);
          await expect(rows).toHaveCount(count);
          // As linhas clonadas podem pedir mídia e fonte de novo: assenta antes de medir.
          await settlePage(page);

          const button = await boxOf(toggle);
          for (let i = 0; i < count; i++) {
            for (const item of [rows.nth(i), rows.nth(i).locator('.project-card__label')]) {
              const box = await boxOf(item);
              expect(
                intersects(button, box),
                `botão ${JSON.stringify(button)} x linha ${i + 1} ${JSON.stringify(box)}`
              ).toBe(false);
            }
          }
        });
      }
    }
  }
});
