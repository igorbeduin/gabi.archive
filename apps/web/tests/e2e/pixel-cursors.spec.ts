import { settleHome } from './fixtures/settle';
import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * Cursores pixelados (#544): a mão (silhueta) em tudo o que se clica, inclusive ícones e itens do
 * Acervo; a mão aberta (grab) no que se arrasta e a fechada (grabbing) durante o arraste e o giro;
 * a seta da Gabi no resto; e os campos de texto com o cursor deles. O desenho do cursor não sai
 * na captura de tela, então a prova é o `cursor` computado, que nomeia a imagem.
 */

const ARROW = '/images/cursor.png';
const HAND = '/images/cursor-hand.png';
const GRAB = '/images/cursor-grab.png';
const GRABBING = '/images/cursor-grabbing.png';

type Box = { x: number; y: number; width: number; height: number };

const cursorOf = (locator: Locator) => locator.evaluate((el) => getComputedStyle(el).cursor);

/** O cursor computado nomeia `image` e termina na palavra-chave nativa de reserva. */
async function expectCursor(locator: Locator, image: string, keyword: string) {
  const cursor = await cursorOf(locator);
  expect(cursor).toContain(image);
  expect(cursor.trim().endsWith(keyword)).toBe(true);
}

/** Arrasta a peça de `/colagens` do centro do desenho até o meio da folha. */
async function dragPieceToSheet(page: Page, visual: Locator) {
  const grab = (await visual.boundingBox()) as Box;
  const sheet = (await page.locator('[data-colagens-sheet]').boundingBox()) as Box;
  await page.mouse.move(grab.x + grab.width / 2, grab.y + grab.height / 2);
  await page.mouse.down();
  await page.mouse.move(sheet.x + sheet.width / 2, sheet.y + sheet.height / 2, { steps: 8 });
  await page.mouse.up();
}

type CaptureWindow = Window & { lastPointerId?: number };

/**
 * Guarda o `pointerId` de cada pointerdown. Escuta na fase de captura da `window`, antes do
 * `stopPropagation` das alças.
 */
async function trackPointerId(page: Page) {
  await page.evaluate(() => {
    window.addEventListener(
      'pointerdown',
      (event) => {
        (window as CaptureWindow).lastPointerId = event.pointerId;
      },
      true
    );
  });
}

/** O elemento segura o ponteiro do último pointerdown: o cursor dele vale fora dele também. */
const hasCapture = (locator: Locator) =>
  locator.evaluate((el) => {
    const id = (window as CaptureWindow).lastPointerId;
    return id !== undefined && el.hasPointerCapture(id);
  });

/** Pressiona no centro de `handle`, arrasta, sai dele e solta, conferindo a mão em cada fase. */
async function expectGrabbingWhileDragging(page: Page, handle: Locator, outside: [number, number]) {
  await expectCursor(handle, GRAB, 'grab');
  const box = (await handle.boundingBox()) as Box;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 10, box.y + box.height / 2 + 10, { steps: 3 });
  await expectCursor(handle, GRABBING, 'grabbing');
  // Fora da alça no meio do gesto: a classe segue e a captura do ponteiro faz o navegador
  // mostrar o cursor da alça, não o do que está embaixo.
  await page.mouse.move(outside[0], outside[1], { steps: 4 });
  await expectCursor(handle, GRABBING, 'grabbing');
  expect(await hasCapture(handle)).toBe(true);
  await page.mouse.up();
  await expectCursor(handle, GRAB, 'grab');
}

test.describe('cursores pixelados (#544)', () => {
  test.skip(({ isMobile }) => isMobile, 'sem cursor de mouse no toque');

  test('mão em link, botão, ícones do canto e item do Acervo; seta no texto', async ({ page }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set] [data-archive-item]').first();
    await expect(item).toBeAttached();
    await expectCursor(item, HAND, 'pointer');
    // A imagem dentro do item também mostra a mão.
    await expectCursor(item.locator('img').first(), HAND, 'pointer');

    // Botão do menu.
    await expectCursor(page.locator('.nav-trigger').first(), HAND, 'pointer');

    // Ícones do canto (#539): o voltar e o globo são links; o desenho dentro deles também.
    await expectCursor(page.locator('#return-button'), HAND, 'pointer');
    await expectCursor(page.locator('.return-button__arrow'), HAND, 'pointer');
    await expectCursor(page.locator('.locale-switch__globe'), HAND, 'pointer');
    // O alto-falante é botão.
    await expectCursor(page.locator('[data-music-toggle]'), HAND, 'pointer');

    // Fora dos clicáveis, a seta de sempre.
    await expectCursor(page.locator('body'), ARROW, 'auto');

    await page.goto('/about');
    const paragraph = page.locator('.about-panel p').first();
    await expect(paragraph).toBeAttached();
    await expectCursor(paragraph, ARROW, 'auto');
    // Link no conteúdo da página.
    await page.goto('/contato');
    const link = page.locator('#main-content a[href]').first();
    await expect(link).toBeAttached();
    await expectCursor(link, HAND, 'pointer');
  });

  test('os três desenhos novos são servidos como PNG', async ({ page }) => {
    for (const image of [HAND, GRAB, GRABBING]) {
      const response = await page.request.get(image);
      expect(response.status(), image).toBe(200);
      expect(response.headers()['content-type'], image).toContain('image/png');
    }
  });

  test('controle desabilitado e campo de texto ficam fora da mão', async ({ page }) => {
    await page.goto('/about');
    const cursors = await page.evaluate(() => {
      const host = document.createElement('div');
      const button = document.createElement('button');
      button.disabled = true;
      const link = document.createElement('a');
      link.href = '#';
      link.setAttribute('aria-disabled', 'true');
      link.append(document.createElement('span'));
      host.append(
        button,
        link,
        document.createElement('input'),
        document.createElement('textarea'),
        document.createElement('select')
      );
      document.body.append(host);
      const read = (selector: string) =>
        getComputedStyle(host.querySelector(selector) as Element).cursor;
      const result = {
        disabledButton: read('button'),
        ariaDisabledChild: read('a span'),
        input: read('input'),
        textarea: read('textarea'),
        select: read('select'),
      };
      host.remove();
      return result;
    });
    expect(cursors.disabledButton).toContain(ARROW);
    expect(cursors.ariaDisabledChild).toContain(ARROW);
    for (const field of [cursors.input, cursors.textarea, cursors.select]) {
      expect(field).not.toContain('/images/cursor');
    }
  });

  test('/colagens: mão aberta parada, fechada no arraste e no giro', async ({ page }) => {
    await page.goto('/colagens');
    await expect(page.locator('[data-colagens-piece]').first()).toHaveAttribute(
      'data-colagens-bound',
      'true'
    );
    // Na bandeja as peças se sobrepõem: usa uma cujo centro do desenho é dela mesma.
    const id = await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>('[data-colagens-piece]')) {
        const visual = el.querySelector('[data-colagens-visual]') as HTMLElement;
        const r = visual.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit && visual.contains(hit)) {
          return el.dataset.colagensPiece;
        }
      }
      return null;
    });
    expect(id).not.toBeNull();
    const piece = page.locator(`[data-colagens-piece="${id}"]`);
    const visual = piece.locator('[data-colagens-visual]');
    await expect(visual).toBeVisible();
    await expectCursor(visual, GRAB, 'grab');

    await trackPointerId(page);
    await expectGrabbingWhileDragging(page, visual, [2, 2]);

    // Na folha a peça ganha a alça de girar: mão aberta parada, fechada girando.
    await dragPieceToSheet(page, visual);
    const rotate = piece.locator('[data-colagens-rotate]');
    await expect(rotate).toBeVisible();
    await expectCursor(rotate, GRAB, 'grab');
    const handle = (await rotate.boundingBox()) as Box;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + 40, handle.y + handle.height / 2 + 40, {
      steps: 4,
    });
    await expectCursor(rotate, GRABBING, 'grabbing');
    await page.mouse.up();
    await expectCursor(rotate, GRAB, 'grab');
  });

  test('Home em debug: alças de arrastar com a mão aberta, botões com a mão', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    await page.goto('/');
    await settleHome(page);

    const inspector = page.locator('[data-collage-inspector="star-right-gif"]');
    const toggle = inspector.locator('[data-collage-edit-toggle]');
    await expectCursor(toggle, HAND, 'pointer');
    await toggle.click();
    await expect(page.locator('[data-collage-editor-item="star-right-gif"]')).toHaveAttribute(
      'data-collage-editing',
      'true'
    );
    await expectCursor(inspector.locator('[data-collage-rotate-handle]'), GRAB, 'grab');
    await trackPointerId(page);
    const shell = page.locator('[data-home-sections]');
    const scaleBefore = Number(await shell.getAttribute('data-home-scale'));
    await expectGrabbingWhileDragging(
      page,
      inspector.locator('[data-collage-drag-handle]'),
      [2, 2]
    );
    // Solta a estrela com o topo fora da janela: no quadro seguinte a Home encolhe até ela caber
    // (#332) e as alças das seções mudam de lugar. Sem o fator de 0,85, que dava folga (#769), isso
    // acontece aqui; espera o ajuste antes de medir a alça da seção. Depois dele, a alça da colagem
    // cai sob a flor invisível do canto, que não pode pegar o ponteiro (#769).
    await expect
      .poll(async () => Number(await shell.getAttribute('data-home-scale')))
      .toBeLessThan(scaleBefore);

    // A alça que move a seção da Home também é de arrastar; sair dela de lado não abre a mão.
    const sectionDrag = page.locator('[data-home-section-drag]:visible').first();
    const sectionBox = (await sectionDrag.boundingBox()) as Box;
    await expectGrabbingWhileDragging(page, sectionDrag, [
      sectionBox.x + sectionBox.width + 200,
      sectionBox.y + sectionBox.height / 2 + 10,
    ]);

    // A faixa de altura da seção é botão, mas puxa na vertical.
    const resize = page.locator('[data-home-section-resize]').first();
    expect(await cursorOf(resize)).toBe('ns-resize');
  });
});
