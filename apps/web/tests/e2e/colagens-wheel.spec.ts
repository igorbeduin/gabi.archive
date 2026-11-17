import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { settleHome, settlePage } from './fixtures/settle';
import { expect, type Page, test } from './fixtures/test';

/**
 * #509: na página de colagens, a roda do mouse gira a peça e Shift (ou Ctrl/⌘) + roda muda o
 * tamanho; uma tooltip ensina os gestos enquanto a peça está segura; e a dica e os botões de baixo
 * têm, na tela, o tamanho da dica da Home.
 */
const manifest = JSON.parse(
  readFileSync(
    path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../../../packages/catalog/db/colagens.manifest.json'
    ),
    'utf8'
  )
) as { order: string[] };
const PIECE = manifest.order[0] as string;
const STORAGE_KEY = 'gabi:colagens:v3';

type Box = { x: number; y: number; width: number; height: number };

async function openColagens(page: Page, url = '/colagens') {
  await page.goto(url);
  await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
  await page.reload();
  await settlePage(page);
}

/** Centro do desenho da peça. */
async function pieceCentre(page: Page, id = PIECE) {
  const box = (await page
    .locator(`[data-colagens-piece="${id}"] [data-colagens-visual]`)
    .boundingBox()) as Box;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Leva a peça para o meio da folha e deixa o mouse sobre ela. */
async function dropOnSheet(page: Page, id = PIECE) {
  const from = await pieceCentre(page, id);
  const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(`[data-colagens-piece="${id}"]`)).toHaveAttribute('data-loose', 'true');
  const at = await pieceCentre(page, id);
  await page.mouse.move(at.x, at.y);
}

function pieceState(page: Page, id = PIECE) {
  return page.locator(`[data-colagens-piece="${id}"]`).evaluate((el) => ({
    rotation: Number((el as HTMLElement).dataset.rotation),
    scale: Number((el as HTMLElement).dataset.scale),
    slider: Number((el.querySelector('[data-colagens-scale]') as HTMLInputElement).value),
  }));
}

/** Rolagem e zoom da página: nenhum dos dois pode mudar com a roda sobre a peça. */
function pageView(page: Page) {
  return page.evaluate(() => ({
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    zoom: window.visualViewport?.scale ?? 1,
    dpr: window.devicePixelRatio,
  }));
}

test.describe('Colagens: roda do mouse sobre a peça (#509)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'roda e Shift são do mouse');
  });

  test('a roda gira; Shift e Ctrl + roda mudam o tamanho; a página não rola nem amplia', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openColagens(page);
    await dropOnSheet(page);
    const view = await pageView(page);
    const start = await pieceState(page);

    await page.mouse.wheel(0, 100);
    await expect
      .poll(async () => (await pieceState(page)).rotation)
      .toBeCloseTo(start.rotation + 15, 0);

    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Shift');
    await expect.poll(async () => (await pieceState(page)).scale).toBeCloseTo(start.scale * 1.1, 1);
    const afterShift = await pieceState(page);
    expect(afterShift.slider).toBeCloseTo(afterShift.scale, 2);

    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect
      .poll(async () => (await pieceState(page)).scale)
      .toBeGreaterThan(afterShift.scale + 0.05);

    expect(await pageView(page)).toEqual(view);
  });

  test('o giro e o tamanho da roda ficam depois de recarregar; recomeçar desfaz', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openColagens(page);
    const initial = await pieceState(page);
    await dropOnSheet(page);
    await page.mouse.wheel(0, 200);
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Shift');
    const changed = await pieceState(page);
    expect(changed.scale).toBeGreaterThan(initial.scale);
    // O debounce da persistência (`PLAY_PERSIST_DEBOUNCE_MS`) grava logo depois.
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key) ?? '', STORAGE_KEY))
      .toContain(`"scale":${changed.scale}`);

    await page.reload();
    await settlePage(page);
    const restored = await pieceState(page);
    expect(restored.rotation).toBeCloseTo(changed.rotation, 1);
    expect(restored.scale).toBe(changed.scale);

    await page.getByRole('button', { name: 'recomeçar' }).click({ force: true });
    const reset = await pieceState(page);
    expect(reset.rotation).toBe(initial.rotation);
    expect(reset.scale).toBe(initial.scale);
  });

  test('no grid das janelas a roda não muda a peça (#273)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openColagens(page);
    const start = await pieceState(page);
    const at = await pieceCentre(page);
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, 100);
    // O handler da roda é síncrono: um quadro depois, o efeito já teria aparecido.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
    expect(await pieceState(page)).toEqual(start);
  });
});

test.describe('Colagens: tooltip dos gestos ao segurar a peça (#509)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'a tooltip é só do mouse');
  });

  for (const { url, rotate, resize } of [
    { url: '/colagens', rotate: 'rotacionar', resize: 'redimensionar' },
    { url: '/en/colagens', rotate: 'rotate', resize: 'resize' },
  ]) {
    test(`${url}: aparece ao segurar, acompanha, a roda age sem soltar, some ao soltar`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openColagens(page, url);
      const tip = page.locator('[data-colagens-gesture-tip]');
      await expect(tip).toBeHidden();

      const from = await pieceCentre(page);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await expect(tip).toBeVisible();
      await expect(tip).toContainText(rotate);
      await expect(tip).toContainText(resize);
      await expect(tip.locator('kbd')).toHaveText(['scroll', 'shift', 'scroll']);
      // Fundo opaco: lê sobre as peças. O Chrome serializa `color-mix` como `color(srgb r g b)`
      // e põe ` / a` só quando há transparência.
      const bg = await tip.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(bg).toMatch(/^(color\(srgb|rgb\()/);
      expect(bg).not.toMatch(/\/\s*[\d.]+\)$|^rgba\(/);

      await page.mouse.move(from.x + 120, from.y + 40, { steps: 4 });
      const tipBox = (await tip.boundingBox()) as Box;
      expect(tipBox.x).toBeGreaterThan(from.x + 120);
      expect(tipBox.y).toBeGreaterThan(from.y + 40);

      const piece = page.locator(`[data-colagens-piece="${PIECE}"]`);
      const before = await pieceState(page);
      await page.mouse.wheel(0, 100);
      await expect.poll(async () => (await pieceState(page)).rotation).not.toBe(before.rotation);
      await expect(piece).toHaveClass(/is-dragging/);

      await page.mouse.up();
      await expect(tip).toBeHidden();
      await expect(piece).not.toHaveClass(/is-dragging/);
    });
  }
});

test.describe('Colagens: dica e botões no tamanho da dica da Home (#509)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'medido nas janelas do desktop');
  });

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`${viewport.width}×${viewport.height}: mesmo tamanho na tela, sem cobrir folha nem janelas`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await settleHome(page);
      const home = await page.evaluate(() => {
        const hint = document.querySelector('.home-nav-hint') as HTMLElement;
        const shell = document.querySelector('[data-home-sections]') as HTMLElement;
        const scale = Number.parseFloat(shell.style.getPropertyValue('--home-scale')) || 1;
        const style = getComputedStyle(hint);
        return {
          size: Number.parseFloat(style.fontSize) * scale,
          spacing: Number.parseFloat(style.letterSpacing) * scale,
          family: style.fontFamily,
          weight: style.fontWeight,
        };
      });

      await openColagens(page);
      const colagens = await page.evaluate(() => {
        const read = (selector: string) => {
          const style = getComputedStyle(document.querySelector(selector) as HTMLElement);
          return {
            size: Number.parseFloat(style.fontSize),
            spacing: Number.parseFloat(style.letterSpacing),
            family: style.fontFamily,
            weight: style.fontWeight,
          };
        };
        return {
          hint: read('.colagens__hint'),
          reset: read('[data-colagens-reset]'),
          save: read('[data-colagens-export]'),
        };
      });

      expect(Math.abs(colagens.hint.size - home.size)).toBeLessThanOrEqual(1);
      expect(Math.abs(colagens.hint.spacing - home.spacing)).toBeLessThanOrEqual(0.1);
      expect(colagens.hint.family).toBe(home.family);
      expect(colagens.hint.weight).toBe(home.weight);
      expect(colagens.reset.size).toBeCloseTo(colagens.hint.size, 1);
      expect(colagens.save.size).toBeCloseTo(colagens.hint.size, 1);

      // O bloco de baixo não cobre a folha nem as janelas, e não corta o texto.
      const boxes = await page.evaluate(() => {
        const rect = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect;
        const chrome = document.querySelector('.colagens__chrome') as HTMLElement;
        const hint = document.querySelector('.colagens__hint') as HTMLElement;
        return {
          chrome: rect(chrome),
          others: [...document.querySelectorAll('[data-colagens-sheet], [data-colagens-tray]')].map(
            rect
          ),
          clipped: hint.scrollWidth > hint.clientWidth + 1,
        };
      });
      for (const other of boxes.others) {
        expect(boxes.chrome.top).toBeGreaterThanOrEqual(other.bottom - 0.5);
      }
      expect(boxes.clipped).toBe(false);
    });
  }
});
