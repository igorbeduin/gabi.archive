import type { Page } from '@playwright/test';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #364 — a flor do menu (`#nav-trigger`, no canto superior esquerdo) tem uma área reservada:
 * nenhuma peça de conteúdo nem elemento clicável começa dentro dela, em nenhuma rota com o menu. A
 * flor tem tamanho fixo e o conteúdo escala com a tela, então o caso difícil são as telas médias
 * (1024 × 576, 1280 × 657), em que a grade do Acervo começava sob a flor.
 */

const VIEWPORTS = [
  { width: 1024, height: 576 },
  { width: 1280, height: 657 },
  { width: 1920, height: 1080 },
];

/**
 * Tablet em retrato e celular, com a flor embaixo (#903): nas páginas que rolam, o conteúdo passa por
 * trás dela durante a rolagem, e a área livre é a do fim da rolagem.
 */
const BOTTOM_VIEWPORTS = [
  { width: 768, height: 1024 },
  { width: 393, height: 727 },
  { width: 320, height: 568 },
  // A altura mínima do corte: a menor em que a flor fica embaixo.
  { width: 320, height: 480 },
];

/** Rotas com o menu e conteúdo perto do canto (a Home esconde a flor). */
const ROUTES = [
  '/about',
  '/archive',
  '/branding',
  '/trabalhos',
  '/colagens',
  '/contato',
  '/showcase/a-leste',
];

/** O elemento no ponto pertence à flor do menu? */
async function hitsFlower(page: Page, x: number, y: number): Promise<string> {
  return page.evaluate(
    ([px, py]) => {
      const el = document.elementFromPoint(px, py);
      if (!el) {
        return 'nada';
      }
      return el.closest('#nav-trigger') ? `flor (${el.tagName}.${el.className})` : 'conteúdo';
    },
    [x, y] as const
  );
}

/**
 * Conteúdo sob a flor: varre o botão da flor numa grade de pontos e, em cada um, olha a pilha
 * inteira (`elementsFromPoint`), fora do menu. Conta o que é clicável, mídia ou texto próprio; os
 * contêineres (painel, palco, `main`) não contam. A pilha respeita o recorte, então uma imagem
 * recortada pela moldura dela só conta onde aparece.
 */
async function contentUnderFlower(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const trigger = document.getElementById('nav-trigger');
    if (!trigger) {
      return ['sem #nav-trigger'];
    }
    const flower = trigger.getBoundingClientRect();

    // Contêiner da página (o painel rolável do About tem `tabindex`): cobre a flor inteira e a
    // maior parte da tela.
    const isContainer = (box: DOMRect) =>
      box.left <= flower.left &&
      box.top <= flower.top &&
      box.right >= flower.right &&
      box.bottom >= flower.bottom &&
      box.width >= innerWidth / 2 &&
      box.height >= innerHeight / 2;
    const isContent = (el: Element) =>
      el.matches(
        'a, button, input, select, textarea, [tabindex], [role="button"], img, video, canvas'
      ) ||
      [...el.childNodes].some(
        (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== ''
      );
    const describe = (el: Element) => {
      const box = el.getBoundingClientRect();
      return `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} em (${Math.round(box.left)}, ${Math.round(box.top)})`;
    };

    const STEP = 4;
    const points: [number, number][] = [];
    for (let x = flower.left + 1; x < flower.right; x += STEP) {
      for (let y = flower.top + 1; y < flower.bottom; y += STEP) {
        points.push([x, y]);
      }
    }
    const found = points
      .flatMap(([x, y]) => document.elementsFromPoint(x, y))
      .filter((el) => !el.closest('.global-nav'))
      .filter((el) => !isContainer(el.getBoundingClientRect()) && isContent(el))
      .map(describe);
    return [...new Set(found)];
  });
}

test.describe('Área reservada da flor do menu (#364)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'as telas medidas são as do desktop; o celular tem as próprias specs');
  });

  for (const viewport of VIEWPORTS) {
    test(`Acervo em ${viewport.width} × ${viewport.height}: a 1ª peça não fica sob a flor`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/archive');
      await settlePage(page);
      const piece = page
        .locator('[data-archive-set] .archive-gallery__row--top .archive-item')
        .first()
        .locator('.archive-item__piece');
      await expect(piece).toBeVisible();
      const box = await piece.boundingBox();
      if (!box) {
        throw new Error('peça sem caixa');
      }

      // Centro e os dois cantos de cima, 2 px para dentro.
      const points = {
        centro: [box.x + box.width / 2, box.y + box.height / 2],
        'canto sup. esq.': [box.x + 2, box.y + 2],
        'canto sup. dir.': [box.x + box.width - 2, box.y + 2],
      } as const;
      for (const [name, [x, y]] of Object.entries(points)) {
        expect(await hitsFlower(page, x, y), `${name} da peça ${JSON.stringify(box)}`).toBe(
          'conteúdo'
        );
      }
    });
  }

  // Um teste por rota × tela: a falha fica isolada e cada um visita uma página só.
  for (const viewport of VIEWPORTS) {
    for (const route of ROUTES) {
      test(`${route} em ${viewport.width} × ${viewport.height}: nada sob a flor`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(route);
        await settlePage(page);
        await expect(page.locator('#nav-trigger')).toBeVisible();
        expect(await contentUnderFlower(page)).toEqual([]);
      });
    }
  }

  for (const viewport of BOTTOM_VIEWPORTS) {
    for (const route of ROUTES) {
      test(`${route} em ${viewport.width} × ${viewport.height}: nada sob a flor no fim da rolagem (#903)`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(route);
        await settlePage(page);
        await expect(page.locator('#nav-trigger')).toBeInViewport({ ratio: 1 });
        // A mídia adiada muda a altura ao carregar: rola de novo até o fim a cada leitura. Só o que
        // a pessoa consegue rolar: conteúdo preso num `overflow: hidden` tem de aparecer como falha.
        await expect
          .poll(async () => {
            await page.evaluate(() => {
              for (const el of document.querySelectorAll('#main-content, #main-content *')) {
                if (/auto|scroll/.test(getComputedStyle(el).overflowY)) {
                  el.scrollTop = el.scrollHeight;
                }
              }
            });
            return contentUnderFlower(page);
          })
          .toEqual([]);
      });
    }
  }
});
