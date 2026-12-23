import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from './fixtures/test';

const manifestPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/catalog/db/colagens.manifest.json'
);

type ColagensManifestFile = {
  order: string[];
  items: Record<string, { id: string }>;
  background?: { key: string };
};

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ColagensManifestFile;
// O `background` antigo (céu) entra como peça comum, no fim (#34).
const pieceIds = manifest.background
  ? [...manifest.order, manifest.background.key.split('/').pop() as string]
  : manifest.order;
const STORAGE_KEY = 'gabi:colagens:v3';

type Box = { x: number; y: number; width: number; height: number };

/** Arrasta a peça do centro do desenho até o ponto (x, y) da tela. */
async function dragPieceTo(page: Page, id: string, x: number, y: number) {
  const grab = (await page
    .locator(`[data-colagens-piece="${id}"] [data-colagens-visual]`)
    .boundingBox()) as Box;
  await page.mouse.move(grab.x + grab.width / 2, grab.y + grab.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
}

/** Leva a peça para um ponto da folha (frações da folha; padrão: o meio). */
async function dragPieceToSheet(page: Page, id: string, fx = 0.5, fy = 0.5) {
  const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
  await dragPieceTo(page, id, sheet.x + sheet.width * fx, sheet.y + sheet.height * fy);
}

function inside(inner: Box, outer: Box, eps = 1) {
  return (
    inner.x >= outer.x - eps &&
    inner.y >= outer.y - eps &&
    inner.x + inner.width <= outer.x + outer.width + eps &&
    inner.y + inner.height <= outer.y + outer.height + eps
  );
}

/** O que está sob o centro de cada peça: nunca a bandeja. */
function pieceCentreHits(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-colagens-piece]')].map((piece) => {
      const visual = piece.querySelector('[data-colagens-visual]') as HTMLElement;
      const r = visual.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        id: piece.dataset.colagensPiece,
        tray: Boolean(hit?.closest('[data-colagens-tray]')),
      };
    })
  );
}

test.describe('Colagens playground', () => {
  test('renders catalog pieces from the media base, not Home leftovers', async ({
    page,
    isMobile,
  }) => {
    await page.goto('/colagens');

    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'light');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(242, 242, 242)');
    await expect(page.locator('.colagens__board')).toHaveCSS('border-radius', '0px');
    // Sem fundo de céu: o palco é 16:9 no desktop (#34) e 2:3 no celular em retrato (#105).
    await expect(page.locator('.colagens__backdrop')).toHaveCount(0);
    await expect(page.locator('[data-colagens-piece="colagem12"]')).toHaveCount(1);
    const boardBox = await page.locator('.colagens__board').boundingBox();
    expect(boardBox).toBeTruthy();
    expect((boardBox?.width ?? 0) / (boardBox?.height ?? 1)).toBeCloseTo(
      isMobile ? 2 / 3 : 16 / 9,
      1
    );
    await expect(page.locator('h1.visually-hidden')).toHaveText('Colagens');
    await expect(page.locator('.colagens__board [data-colagens-piece]')).toHaveCount(
      pieceIds.length
    );
    await expect(page.locator('[data-collage-edit-toggle]')).toHaveCount(0);
    await expect(page.locator('[data-colagens-rotate]')).toHaveCount(pieceIds.length);
    await expect(page.locator('[data-colagens-scale]')).toHaveCount(pieceIds.length);
    await expect(page.locator('.colagens__hint')).toHaveText(
      '(° ｡ * Arraste as peças, gire e coloque por cima * ｡ °)'
    );
    await expect(page.getByRole('button', { name: 'recomeçar' })).toBeVisible();

    const srcs = await page
      .locator('.colagens__board [data-colagens-piece] img')
      .evaluateAll((els) => els.map((el) => el.getAttribute('src') || ''));
    expect(srcs.length).toBe(pieceIds.length);
    for (const src of srcs) {
      expect(src).toMatch(/^https:\/\/[^/]+\/colagens\//);
      expect(src).not.toMatch(
        /flor-suave|polaroid\.png|chaveiro\.(png|webp)|coelho_|\/relogio|gabi-perolas/
      );
    }

    await page.locator('#nav-trigger').click();
    await expect(page.locator('.nav-drawer__link[data-nav-href="/colagens"]')).toBeVisible();
  });

  test('home menu includes Colagens after Archive', async ({ page }) => {
    await page.goto('/');

    const links = page.locator('.collage__nav a.collage__nav-link');
    await expect(links.nth(1)).toHaveAttribute('href', '/archive');
    await expect(links.nth(2)).toHaveAttribute('href', '/colagens');
  });

  test('pieces use the AVIF/WebP variants, with the PNG as fallback (#192)', async ({ page }) => {
    await page.goto('/colagens');
    const first = page.locator('.colagens__board [data-colagens-piece] picture').first();
    await expect(first.locator('source[type="image/avif"]')).toHaveAttribute('srcset', /\.avif$/);
    await expect(first.locator('source[type="image/webp"]')).toHaveAttribute('srcset', /\.webp$/);
    await expect(first.locator('img')).toHaveAttribute('src', /\.(png|jpg)$/);
    // O navegador escolhe o AVIF (Chromium), não baixa o PNG de 1 a 2 MB.
    await expect
      .poll(() => first.locator('img').evaluate((img) => (img as HTMLImageElement).currentSrc))
      .toMatch(/\.avif$/);
    // O AVIF escolhido carregou (aqui, a fixture local do R2): a peça não ficou quebrada.
    await expect
      .poll(() => first.locator('img').evaluate((img) => (img as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  });

  test('dragging a piece moves it and stacking brings it to the front', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop only until the mobile layout of #105');
    test.skip(pieceIds.length < 2, 'catalog needs at least two pieces');
    await page.goto('/colagens');

    const firstId = pieceIds[0];
    const secondId = pieceIds[1];
    const first = page.locator(`[data-colagens-piece="${firstId}"]`);
    const second = page.locator(`[data-colagens-piece="${secondId}"]`);
    const firstVisual = first.locator('[data-colagens-visual]');

    // No grid da janela, a peça só se arrasta: girar e escalar são da folha (#273).
    await expect(first.locator('[data-colagens-rotate]')).toBeHidden();
    await expect(first.locator('[data-colagens-scale]')).toBeHidden();

    const before = await first.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex };
    });

    // Arrasta a partir do centro do desenho (o ponto que o hover agarra) para a folha.
    await expect(firstVisual).toBeVisible();
    await dragPieceToSheet(page, firstId);
    await expect(first.locator('[data-colagens-rotate]')).toBeVisible();
    await expect(first.locator('[data-colagens-scale]')).toBeVisible();

    const after = await first.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: Number(el.style.zIndex || '0') };
    });

    expect(Math.abs(after.x - before.x) + Math.abs(after.y - before.y)).toBeGreaterThan(20);

    // A segunda peça largada por cima da primeira na folha fica no topo da pilha.
    await dragPieceToSheet(page, secondId);
    const hit = await page.evaluate(() => {
      const s = (
        document.querySelector('[data-colagens-sheet]') as HTMLElement
      ).getBoundingClientRect();
      return (
        document
          .elementFromPoint(s.left + s.width / 2, s.top + s.height / 2)
          ?.closest<HTMLElement>('[data-colagens-piece]')?.dataset.colagensPiece ?? null
      );
    });
    expect(hit).toBe(secondId);
    const z = (el: HTMLElement) => Number.parseInt(getComputedStyle(el).zIndex, 10);
    expect(await second.evaluate(z)).toBeGreaterThan(await first.evaluate(z));
  });

  test('persists layout across reload and recomeçar restores the initial collage', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop only until the mobile layout of #105');
    test.skip(pieceIds.length < 1, 'catalog needs a piece');
    await page.goto('/colagens');
    await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
    await page.reload();

    const pieceId = pieceIds[0];
    const piece = page.locator(`[data-colagens-piece="${pieceId}"]`);
    const visual = piece.locator('[data-colagens-visual]');
    const slider = piece.locator('[data-colagens-scale]');

    const initial = await piece.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });

    await expect(visual).toBeVisible();
    await dragPieceToSheet(page, pieceId, 0.4, 0.6);
    // A escala muda com o mouse no slider, como a visitante faz (#271).
    const sliderBox = await slider.boundingBox();
    await page.mouse.click(
      (sliderBox?.x ?? 0) + (sliderBox?.width ?? 0) / 2,
      (sliderBox?.y ?? 0) + (sliderBox?.height ?? 0) * 0.3
    );

    const moved = await piece.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });
    expect(Math.abs(moved.x - initial.x) + Math.abs(moved.y - initial.y)).toBeGreaterThan(20);
    expect(Number(moved.scale)).toBeGreaterThan(1.5);

    const stored = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
    expect(stored).toBeTruthy();
    expect(stored).toContain(pieceId);
    expect(stored).toContain(`"scale":${moved.scale}`);

    await page.reload();

    const restored = await piece.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });
    expect(Math.abs(restored.x - moved.x)).toBeLessThan(8);
    expect(Math.abs(restored.y - moved.y)).toBeLessThan(8);
    expect(restored.z).toBe(moved.z);
    expect(restored.scale).toBe(moved.scale);

    await page.getByRole('button', { name: 'recomeçar' }).click({ force: true });

    const afterReset = await piece.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, z: el.style.zIndex, scale: el.dataset.scale };
    });
    expect(Math.abs(afterReset.x - initial.x)).toBeLessThan(8);
    expect(Math.abs(afterReset.y - initial.y)).toBeLessThan(8);
    expect(afterReset.z).toBe(initial.z);
    expect(afterReset.scale).toBe(initial.scale);
    expect(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toBeNull();
  });

  test('o slider de tamanho responde ao mouse: clique, arraste nos dois sentidos e persiste (#271)', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop only until the mobile layout of #105');
    test.skip(pieceIds.length < 1, 'catalog needs a piece');
    await page.goto('/colagens');
    await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
    await page.reload();

    const pieceId = pieceIds[0];
    const piece = page.locator(`[data-colagens-piece="${pieceId}"]`);
    const slider = piece.locator('[data-colagens-scale]');
    const readPiece = () =>
      piece.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left, y: r.top, rotation: el.dataset.rotation, scale: el.dataset.scale };
      });
    // O slider aparece com a peça solta na folha (#273).
    await dragPieceToSheet(page, pieceId);
    await expect(slider).toBeVisible();
    const initial = await readPiece();
    expect(initial.scale).toBe('1');

    const box = await slider.boundingBox();
    expect(box).toBeTruthy();
    const cx = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const top = (box?.y ?? 0) + 2;
    const bottom = (box?.y ?? 0) + (box?.height ?? 0) - 2;
    const middle = (box?.y ?? 0) + (box?.height ?? 0) / 2;
    const scaleNow = async () => Number((await readPiece()).scale);

    // Clique no meio: a escala vai para o ponto clicado (~1,6 numa faixa de 0,2 a 3).
    await page.mouse.click(cx, middle);
    await expect.poll(scaleNow).toBeGreaterThan(1.3);
    expect(await scaleNow()).toBeLessThan(1.9);

    // Arraste para cima: cresce durante o arraste, até o máximo.
    await page.mouse.move(cx, middle);
    await page.mouse.down();
    await page.mouse.move(cx, (middle + top) / 2, { steps: 4 });
    const midDrag = await scaleNow();
    expect(midDrag).toBeGreaterThan(1.9);
    await page.mouse.move(cx, top - 30, { steps: 4 });
    await page.mouse.up();
    await expect.poll(scaleNow).toBe(3);

    // Arraste para baixo: encolhe até o mínimo.
    await page.mouse.move(cx, top);
    await page.mouse.down();
    await page.mouse.move(cx, bottom + 30, { steps: 8 });
    await page.mouse.up();
    await expect.poll(scaleNow).toBe(0.2);

    // Mexer no slider não arrasta nem gira a peça.
    const after = await readPiece();
    expect(Math.abs(after.x - initial.x) + Math.abs(after.y - initial.y)).toBeLessThan(1);
    expect(after.rotation).toBe(initial.rotation);

    await page.mouse.click(cx, middle);
    await expect.poll(scaleNow).toBeGreaterThan(1.3);
    const chosen = await scaleNow();
    await expect
      .poll(() => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY))
      .toContain(`"scale":${chosen}`);

    await page.reload();
    expect(await scaleNow()).toBe(chosen);
    await expect(slider).toHaveValue(String(chosen));
  });

  test('pieces start in the grid of the two windows, leaving the sheet free (#273)', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'the windows are the desktop layout (#105)');
    for (const [width, height] of [
      [1366, 768],
      [1600, 900],
      [2560, 1440],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto('/colagens');
      const board = await page.locator('.colagens__board').boundingBox();
      expect(board).toBeTruthy();
      const stage = board as Box;
      // O palco cabe inteiro na viewport travada.
      expect(stage.x).toBeGreaterThanOrEqual(-1);
      expect(stage.y).toBeGreaterThanOrEqual(-1);
      expect(stage.x + stage.width).toBeLessThanOrEqual(width + 1);
      expect(stage.y + stage.height).toBeLessThanOrEqual(height + 1);

      const trays = await Promise.all(
        (['left', 'right'] as const).map(
          async (side) =>
            (await page.locator(`[data-colagens-tray="${side}"]`).boundingBox()) as Box
        )
      );
      const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
      const boxes = await page.locator('[data-colagens-piece]').evaluateAll((els) =>
        els.map((el) => {
          const r = (
            el.querySelector('[data-colagens-visual]') as HTMLElement
          ).getBoundingClientRect();
          return {
            id: (el as HTMLElement).dataset.colagensPiece,
            box: { x: r.left, y: r.top, width: r.width, height: r.height },
          };
        })
      );
      for (const { id, box } of boxes) {
        expect(
          trays.some((tray) => inside(box, tray)),
          `${id} dentro de uma janela @${width}`
        ).toBe(true);
        expect(
          box.x + box.width < sheet.x || box.x > sheet.x + sheet.width,
          `${id} @${width}`
        ).toBe(true);
      }
    }
  });

  test('a piece leaves the grid only to the sheet; the title hides until recomeçar (#273)', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop only until the mobile layout of #105');
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/colagens');
    await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
    await page.reload();
    const title = page.getByRole('heading', { level: 2, name: 'Faça Sua Colagem' });
    await expect(title).toBeVisible();

    const id = pieceIds[0] as string;
    const piece = page.locator(`[data-colagens-piece="${id}"]`);
    const cell = (await piece.locator('[data-colagens-visual]').boundingBox()) as Box;

    // Largada fora da folha (no meio do caminho até a outra janela): volta à célula.
    const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
    await dragPieceTo(page, id, sheet.x - 8, sheet.y + sheet.height / 2);
    const back = (await piece.locator('[data-colagens-visual]').boundingBox()) as Box;
    expect(Math.abs(back.x - cell.x) + Math.abs(back.y - cell.y)).toBeLessThan(2);
    await expect(piece).not.toHaveAttribute('data-loose', 'true');
    // Voltou para o grid: a colagem não começou, o título fica.
    await expect(page.locator('.colagens__title')).toHaveCSS('opacity', '1');

    // Na folha: fica solta e o título some, também depois do reload.
    await dragPieceToSheet(page, id);
    await expect(piece).toHaveAttribute('data-loose', 'true');
    await expect(page.locator('.colagens__title')).toHaveCSS('opacity', '0');
    await page.reload();
    await expect(piece).toHaveAttribute('data-loose', 'true');
    await expect(page.locator('.colagens__title')).toHaveCSS('opacity', '0');

    // Recomeçar: a peça volta à célula e o título volta.
    await page.getByRole('button', { name: 'recomeçar' }).click({ force: true });
    await expect(piece).not.toHaveAttribute('data-loose', 'true');
    await expect(page.locator('.colagens__title')).toHaveCSS('opacity', '1');
    const reset = (await piece.locator('[data-colagens-visual]').boundingBox()) as Box;
    expect(Math.abs(reset.x - cell.x) + Math.abs(reset.y - cell.y)).toBeLessThan(2);
  });

  test('drops the arrangement saved for the old square stage', async ({ page }) => {
    await page.goto('/colagens');
    await page.evaluate(() =>
      localStorage.setItem(
        'gabi:colagens',
        JSON.stringify({ v: 1, w: 500, h: 500, stackTop: 20, pieces: [] })
      )
    );
    await page.evaluate(() =>
      localStorage.setItem(
        'gabi:colagens:v2',
        JSON.stringify({ v: 1, w: 1600, h: 900, stackTop: 20, pieces: [] })
      )
    );
    await page.reload();
    expect(await page.evaluate(() => localStorage.getItem('gabi:colagens'))).toBeNull();
    // O arranjo da prancha antiga (#34) também sai: as peças começam no grid (#273).
    expect(await page.evaluate(() => localStorage.getItem('gabi:colagens:v2'))).toBeNull();
  });

  test('the sheet: white 2:3 card, star pin and a title that does not block (#35)', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop only until the mobile layout of #105');
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/colagens');
    const sheet = page.locator('[data-colagens-sheet]');
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    expect(
      Number.parseFloat(await sheet.evaluate((el) => getComputedStyle(el).borderTopLeftRadius))
    ).toBeGreaterThan(10);
    const box = (await sheet.boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    expect(box.width / box.height).toBeCloseTo(2 / 3, 1);
    expect(box.x + box.width / 2).toBeCloseTo(800, -1);

    const pin = page.locator('.colagens__pin');
    const pinBox = (await pin.boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    expect(pinBox.x + pinBox.width / 2).toBeCloseTo(box.x + box.width / 2, -1);
    expect(Math.abs(pinBox.y + pinBox.height / 2 - box.y)).toBeLessThan(pinBox.height);

    const title = page.locator('.colagens__title');
    // Nome acessível do título visível (o DynamicTitle duplica o texto no DOM).
    await expect(page.getByRole('heading', { level: 2, name: 'Faça Sua Colagem' })).toBeVisible();
    await expect(title).toHaveCSS('pointer-events', 'none');
    // As três linhas ficam dentro da folha, longe das janelas (#273).
    for (const line of [1, 2, 3]) {
      const lineBox = (await page
        .locator(`.colagens__title-line--${line}`)
        .boundingBox()) as typeof box;
      expect(inside(lineBox, box), `linha ${line} dentro da folha`).toBe(true);
    }
    // As peças ficam numa camada acima do título: arrastar por cima dele funciona.
    const zTitle = Number(await title.evaluate((el) => getComputedStyle(el).zIndex));
    const zPieces = Number(
      await page.locator('.colagens .collage').evaluate((el) => getComputedStyle(el).zIndex)
    );
    expect(zPieces).toBeGreaterThan(zTitle);
  });

  test('as janelas: rosa dos dois lados, da altura da folha, por baixo das peças (#273)', async ({
    page,
    isMobile,
  }) => {
    if (isMobile) {
      // No celular retrato (#105, opção A): as janelas laterais seguem ocultas e entra a bandeja retrô horizontal na base.
      await page.goto('/colagens');
      await expect(page.locator('[data-colagens-tray]').first()).toBeHidden();
      await expect(page.locator('[data-colagens-dock]')).toBeVisible();
      await expect(page.locator('[data-colagens-dock-item]')).toHaveCount(pieceIds.length);
      return;
    }
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/colagens');
    // A bandeja retrô horizontal é exclusiva do celular retrato (#105): invisível no desktop.
    await expect(page.locator('[data-colagens-dock]')).toBeHidden();
    // O protótipo por query string saiu: só existe a janela escolhida.
    await expect(page.locator('[data-tray-variant]')).toHaveCount(0);
    const trays = page.locator('[data-colagens-tray]');
    await expect(trays).toHaveCount(2);
    await expect(page.locator('.colagens__tray-bar')).toHaveCount(2);
    await expect(page.locator('.colagens__tray-button')).toHaveCount(6);
    const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
    for (const side of ['left', 'right'] as const) {
      const tray = page.locator(`[data-colagens-tray="${side}"]`);
      await expect(tray).toBeVisible();
      await expect(tray).toHaveAttribute('aria-hidden', 'true');
      await expect(tray).toHaveCSS('pointer-events', 'none');
      // O rosa do "About me" da Home (o rosa da paleta, #702) no traço; o corpo é um véu translúcido.
      await expect(tray).toHaveCSS('border-top-color', 'rgb(255, 198, 247)');
      const body = await tray.evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(body).not.toBe('rgb(255, 198, 247)');
      const box = (await tray.boundingBox()) as Box;
      // Fora da folha: a exportação recorta a folha, então a janela não sai no PNG (#36).
      const outside = side === 'left' ? box.x + box.width < sheet.x : box.x > sheet.x + sheet.width;
      expect(outside, `janela ${side} fora da folha`).toBe(true);
      // Mesma altura da folha; mais estreita: a folha é o maior conteúdo.
      expect(Math.abs(box.y - sheet.y)).toBeLessThan(2);
      expect(Math.abs(box.height - sheet.height)).toBeLessThan(2);
      expect(box.width).toBeLessThan(sheet.width);
    }
    // Por baixo das peças: o centro de cada peça continua sendo a peça.
    for (const hit of await pieceCentreHits(page)) {
      expect(hit.tray, `${hit.id}`).toBe(false);
    }
  });

  test('a piece dropped on the sheet stays on top and keeps its sheet coordinates on resize (#35)', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'desktop only until the mobile layout of #105');
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/colagens');
    await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
    await page.reload();
    const piece = page.locator('[data-colagens-piece="colagem-05"]');
    const visual = piece.locator('[data-colagens-visual]');
    const sheet = page.locator('[data-colagens-sheet]');
    const sheetBox = (await sheet.boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const grab = (await visual.boundingBox()) as typeof sheetBox;
    // Arrasta para o meio da folha.
    await page.mouse.move(grab.x + grab.width / 2, grab.y + grab.height / 2);
    await page.mouse.down();
    await page.mouse.move(sheetBox.x + sheetBox.width / 2, sheetBox.y + sheetBox.height / 2, {
      steps: 8,
    });
    await page.mouse.up();

    const inSheet = async () =>
      page.evaluate(() => {
        const s = (
          document.querySelector('[data-colagens-sheet]') as HTMLElement
        ).getBoundingClientRect();
        const p = (
          document.querySelector('[data-colagens-piece="colagem-05"]') as HTMLElement
        ).getBoundingClientRect();
        const cx = p.left + p.width / 2;
        const cy = p.top + p.height / 2;
        const hit = document.elementFromPoint(cx, cy)?.closest('[data-colagens-piece]');
        return {
          x: (p.left - s.left) / s.width,
          y: (p.top - s.top) / s.height,
          w: p.width / s.width,
          onTop: (hit as HTMLElement | null)?.dataset.colagensPiece === 'colagem-05',
        };
      });
    const before = await inSheet();
    expect(before.onTop).toBe(true);
    expect(before.x).toBeGreaterThan(0.1);
    expect(before.x).toBeLessThan(0.9);

    await page.setViewportSize({ width: 1366, height: 768 });
    // A folha acompanha a viewport: medir só depois que o layout novo saiu.
    await expect.poll(async () => (await sheet.boundingBox())?.width).not.toBe(sheetBox.width);
    const after = await inSheet();
    expect(after.x).toBeCloseTo(before.x, 2);
    expect(after.y).toBeCloseTo(before.y, 2);
    expect(after.w).toBeCloseTo(before.w, 2);

    // Mexer no tamanho (teclado) depois do resize não move a peça, nem no reload.
    const slider = piece.locator('[data-colagens-scale]');
    await slider.focus();
    await page.keyboard.press('ArrowUp');
    const scaled = await inSheet();
    expect(scaled.x).toBeCloseTo(before.x, 2);
    expect(scaled.y).toBeCloseTo(before.y, 2);
    await page.reload();
    const reloaded = await inSheet();
    expect(reloaded.x).toBeCloseTo(before.x, 2);
    expect(reloaded.y).toBeCloseTo(before.y, 2);
  });

  test('salvar imagem downloads the 2000×3000 sheet as a PNG with the pieces on it (#36)', {
    tag: '@r2-media',
  }, async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop only until the mobile layout of #105');
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/colagens');
    await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
    await page.reload();

    // Leva o céu (azul, opaco) para o meio da folha.
    const visual = page.locator('[data-colagens-piece="colagem12"] [data-colagens-visual]');
    const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as {
      x: number;
      y: number;
      width: number;
      height: number;
    };
    const grab = (await visual.boundingBox()) as typeof sheet;
    await page.mouse.move(grab.x + grab.width / 2, grab.y + grab.height / 2);
    await page.mouse.down();
    await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2, { steps: 8 });
    await page.mouse.up();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'salvar imagem' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^gabi-archive-colagem-\d{4}-\d{2}-\d{2}\.png$/);
    const path = await download.path();

    const { default: sharp } = await import('sharp');
    const { data, info } = await sharp(path)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // A folha é 2000×3000; acima dela, a faixa do alfinete (#798).
    expect(info.width).toBe(2000);
    const sheetTop = info.height - 3000;
    expect(sheetTop).toBeGreaterThanOrEqual(0);
    const pixel = (x: number, sheetY: number) => {
      const i = ((sheetTop + sheetY) * info.width + x) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    };
    // Canto arredondado recortado (transparente); folha branca perto da borda.
    expect(pixel(2, 2)[3]).toBe(0);
    expect(pixel(1000, 2900)).toEqual([255, 255, 255, 255]);
    // O céu no meio da folha: pixel azulado, não branco (imagem do R2 desenhada, sem "tainted canvas").
    const [r, g, b] = pixel(1000, 1500);
    expect(b).toBeGreaterThan(r as number);
    expect([r, g, b]).not.toEqual([255, 255, 255]);
  });

  test('salvar imagem keeps the whole star pin above the sheet (#798)', {
    tag: '@r2-media',
  }, async ({ page, isMobile }) => {
    test.skip(isMobile, 'desktop only until the mobile layout of #105');
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/colagens');
    await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
    await page.reload();
    // Na tela, o alfinete passa da borda de cima da folha.
    const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
    const pin = (await page.locator('.colagens__pin').boundingBox()) as Box;
    expect(pin.y).toBeLessThan(sheet.y);

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'salvar imagem' }).click();
    const download = await downloadPromise;
    const { default: sharp } = await import('sharp');
    const { data, info } = await sharp(await download.path())
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    // A folha continua com 2000 de largura e 2:3; a faixa de cima é a altura a mais.
    expect(info.width).toBe(2000);
    const sheetTop = info.height - 3000;
    expect(sheetTop).toBeGreaterThan(0);
    // Faixa pequena: só o alfinete e uma margem, perto do tamanho de hoje.
    expect(sheetTop).toBeLessThan(300);
    const alpha = (x: number, y: number) => data[(y * info.width + x) * 4 + 3] as number;
    const opaqueRows = (from: number, to: number) => {
      const rows: number[] = [];
      for (let y = from; y < to; y++) {
        for (let x = 0; x < info.width; x++) {
          if (alpha(x, y) > 0) {
            rows.push(y);
            break;
          }
        }
      }
      return rows;
    };
    // A primeira linha não transparente (o topo do alfinete) fica acima da folha, com uma margem
    // transparente em cima: a estrelinha inteira, sem corte.
    const rows = opaqueRows(0, sheetTop);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toBeGreaterThan(0);
    expect(rows[0]).toBeLessThan(sheetTop);
    // O que está acima da folha é só o alfinete, no meio da largura (~890–1110 px): fora da faixa
    // horizontal dele, as linhas da faixa são transparentes.
    let opaqueOutside = 0;
    for (let y = 0; y < sheetTop; y++) {
      for (let x = 0; x < info.width; x++) {
        if ((x < 800 || x > 1200) && alpha(x, y) > 0) {
          opaqueOutside++;
        }
      }
    }
    expect(opaqueOutside).toBe(0);
    // A folha: cantos arredondados transparentes, branca perto da borda de baixo.
    expect(alpha(2, sheetTop + 2)).toBe(0);
    const i = ((info.height - 100) * info.width + 1000) * 4;
    expect([data[i], data[i + 1], data[i + 2], data[i + 3]]).toEqual([255, 255, 255, 255]);
  });

  test.describe('Colagens no celular em retrato (#105)', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

    test('prancheta 2:3 grande sem colidir com a flor, bandeja retrô na base e ações >= 44 px (PT e EN)', async ({
      page,
    }) => {
      for (const { path: url, dockTitle, resetLabel, saveLabel } of [
        {
          path: '/colagens',
          dockTitle: 'peças — toque para colar',
          resetLabel: 'recomeçar',
          saveLabel: 'salvar imagem',
        },
        {
          path: '/en/colagens',
          dockTitle: 'pieces — tap to place',
          resetLabel: 'start over',
          saveLabel: 'save image',
        },
      ]) {
        await page.goto(url);
        await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
        await page.reload();

        const flower = (await page.locator('#nav-trigger').boundingBox()) as Box;
        const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
        const dock = (await page.locator('[data-colagens-dock]').boundingBox()) as Box;
        expect(sheet.width).toBeGreaterThanOrEqual(220);
        expect(sheet.width / sheet.height).toBeCloseTo(2 / 3, 1);
        const corner = (await page.locator('.global-return').boundingBox()) as Box;
        expect(sheet.y).toBeGreaterThanOrEqual(corner.y + corner.height);
        expect(dock.y).toBeGreaterThanOrEqual(sheet.y + sheet.height);
        await expect(page.locator('.colagens__dock-title')).toHaveText(dockTitle);

        // Bandeja com rolagem horizontal e miniaturas tocáveis >= 44 px.
        const stripScroll = await page
          .locator('.colagens__dock-strip')
          .evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
        expect(stripScroll.scrollWidth).toBeGreaterThan(stripScroll.clientWidth);
        const firstThumb = (await page
          .locator('[data-colagens-dock-item]')
          .first()
          .boundingBox()) as Box;
        expect(firstThumb.width).toBeGreaterThanOrEqual(44);
        expect(firstThumb.height).toBeGreaterThanOrEqual(44);

        for (const label of [resetLabel, saveLabel]) {
          const btn = (await page.getByRole('button', { name: label }).boundingBox()) as Box;
          expect(btn.height, `${url} ${label}`).toBeGreaterThanOrEqual(44);
          // A flor fica embaixo (#903) e não cobre os botões.
          expect(btn.y + btn.height, `${url} ${label}`).toBeLessThanOrEqual(flower.y);
        }
      }
    });

    test('toque coloca na folha, controles só na peça selecionada, pinça/giro 2 dedos, persiste e recomeçar limpa', async ({
      page,
    }) => {
      test.skip(pieceIds.length < 2, 'catalog needs at least two pieces');
      await page.goto('/colagens');
      await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
      await page.reload();

      const firstId = pieceIds[0] as string;
      const secondId = pieceIds[1] as string;
      const firstPiece = page.locator(`[data-colagens-piece="${firstId}"]`);
      const secondPiece = page.locator(`[data-colagens-piece="${secondId}"]`);
      const firstThumb = page.locator(`[data-colagens-dock-item="${firstId}"]`);
      const secondThumb = page.locator(`[data-colagens-dock-item="${secondId}"]`);

      await firstThumb.click();
      await expect(firstPiece).toHaveAttribute('data-loose', 'true');
      await expect(firstPiece).toHaveAttribute('data-selected', 'true');
      await expect(firstThumb).toHaveAttribute('data-used', 'true');
      await expect(page.locator('.colagens__title')).toHaveCSS('opacity', '0');
      await expect(firstPiece.locator('[data-colagens-rotate]')).toBeVisible();

      // Segunda peça passa a ser a selecionada; os controles da primeira se escondem (híbrido).
      await secondThumb.click();
      await expect(secondPiece).toHaveAttribute('data-loose', 'true');
      await expect(secondPiece).toHaveAttribute('data-selected', 'true');
      await expect(firstPiece).not.toHaveAttribute('data-selected', 'true');
      await expect(secondPiece.locator('[data-colagens-rotate]')).toBeVisible();
      await expect(firstPiece.locator('[data-colagens-rotate]')).toBeHidden();

      // Pinça + giro com dois dedos (TouchEvent) redimensiona e gira a peça selecionada.
      const beforePinch = await secondPiece.evaluate((el) => ({
        scale: Number(el.dataset.scale ?? '1'),
        rotation: Number(el.dataset.rotation ?? '0'),
      }));
      await secondPiece.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const makeTouch = (id: number, x: number, y: number) =>
          new Touch({ identifier: id, target: el, clientX: x, clientY: y, pageX: x, pageY: y });
        const startTouches = [makeTouch(1, cx - 30, cy), makeTouch(2, cx + 30, cy)];
        const moveTouches = [makeTouch(1, cx - 50, cy - 30), makeTouch(2, cx + 50, cy + 30)];
        el.dispatchEvent(
          new TouchEvent('touchstart', {
            bubbles: true,
            cancelable: true,
            touches: startTouches,
            targetTouches: startTouches,
            changedTouches: startTouches,
          })
        );
        el.dispatchEvent(
          new TouchEvent('touchmove', {
            bubbles: true,
            cancelable: true,
            touches: moveTouches,
            targetTouches: moveTouches,
            changedTouches: moveTouches,
          })
        );
        el.dispatchEvent(
          new TouchEvent('touchend', {
            bubbles: true,
            cancelable: true,
            touches: [],
            targetTouches: [],
            changedTouches: moveTouches,
          })
        );
      });
      const afterPinch = await secondPiece.evaluate((el) => ({
        scale: Number(el.dataset.scale ?? '1'),
        rotation: Number(el.dataset.rotation ?? '0'),
      }));
      expect(afterPinch.scale).toBeGreaterThan(beforePinch.scale + 0.3);
      expect(Math.abs(afterPinch.rotation - beforePinch.rotation)).toBeGreaterThan(15);

      // Recarregar mantém as peças coladas na folha e a escala/rotação salvas.
      await page.reload();
      await expect(firstPiece).toHaveAttribute('data-loose', 'true');
      await expect(secondPiece).toHaveAttribute('data-loose', 'true');
      await expect(firstThumb).toHaveAttribute('data-used', 'true');
      const restored = await secondPiece.evaluate((el) => ({
        scale: Number(el.dataset.scale ?? '1'),
        rotation: Number(el.dataset.rotation ?? '0'),
      }));
      expect(restored.scale).toBeCloseTo(afterPinch.scale, 1);
      expect(restored.rotation).toBeCloseTo(afterPinch.rotation, 0);

      // Recomeçar limpa tudo e restaura o título e a bandeja.
      await page.getByRole('button', { name: 'recomeçar' }).click();
      await expect(firstPiece).not.toHaveAttribute('data-loose', 'true');
      await expect(secondPiece).not.toHaveAttribute('data-loose', 'true');
      await expect(firstThumb).toHaveAttribute('data-used', 'false');
      await expect(page.locator('.colagens__title')).toHaveCSS('opacity', '1');
    });

    test('peça perto da borda esquerda/topo sobrevive ao reload, arrastar fora devolve e exportação ignora peças não coladas (#105)', async ({
      page,
    }) => {
      await page.goto('/colagens');
      await page.evaluate((key) => localStorage.removeItem(key), STORAGE_KEY);
      await page.reload();

      const pieceId = pieceIds[0] as string;
      const piece = page.locator(`[data-colagens-piece="${pieceId}"]`);
      const thumb = page.locator(`[data-colagens-dock-item="${pieceId}"]`);
      await thumb.click();
      await expect(piece).toHaveAttribute('data-loose', 'true');

      // Arrasta para perto da borda esquerda/topo da folha (left < 0, centro dentro da folha).
      const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
      await dragPieceTo(page, pieceId, sheet.x + 12, sheet.y + 12);
      await expect(piece).toHaveAttribute('data-loose', 'true');

      // Reload mantém a peça na folha (não some por causa do centro medido em 0×0).
      await page.reload();
      await expect(piece).toHaveAttribute('data-loose', 'true');
      await expect(thumb).toHaveAttribute('data-used', 'true');

      // Exportação no celular inclui apenas o alfinete + a única peça solta (ignora as ocultas).
      const exportedPieces = await page.evaluate(() => {
        const sheetEl = document.querySelector<HTMLElement>('[data-colagens-sheet]');
        if (!sheetEl) {
          return -1;
        }
        const s = sheetEl.getBoundingClientRect();
        return [...document.querySelectorAll<HTMLElement>('[data-colagens-piece]')].filter((el) => {
          if (getComputedStyle(el).visibility === 'hidden') {
            return false;
          }
          const visual = el.querySelector<HTMLElement>('[data-colagens-visual]');
          const drawn = (visual ?? el).getBoundingClientRect();
          return (
            drawn.width > 0 &&
            drawn.height > 0 &&
            drawn.right > s.left &&
            drawn.left < s.right &&
            drawn.bottom > s.top &&
            drawn.top < s.bottom
          );
        }).length;
      });
      expect(exportedPieces).toBe(1);

      // Arrastar para fora da folha devolve a peça à bandeja e volta o título.
      await dragPieceTo(page, pieceId, 8, sheet.y + sheet.height + 60);
      await expect(piece).not.toHaveAttribute('data-loose', 'true');
      await expect(thumb).toHaveAttribute('data-used', 'false');
      await expect(page.locator('.colagens__title')).toHaveCSS('opacity', '1');
    });
  });
});
