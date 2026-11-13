import type { Page } from '@playwright/test';
import { expect, test } from './fixtures/test';

/**
 * Guarda do layout no celular (#302). A viewport é travada (sem rolagem da página), então o que
 * fica sobreposto ou fora da tela no celular não tem como ser lido nem tocado.
 *
 * - Páginas estáticas (`/about`, `/contato`): nenhum bloco de texto se sobrepõe a outro (caixas
 *   do texto de cada bloco) e nada interativo fica fora da tela.
 * - Listagens, Showcase, Acervo e Colagens têm layout próprio: só "nada interativo fora da tela".
 * - A Home (`/`, `/en`) encolhe a composição inteira até caber (#312): "nada interativo fora da
 *   tela" (a sobreposição da dica com o botão de contato fica em `home-fit.spec.ts`).
 */

const VIEWPORTS = [
  { width: 393, height: 727 },
  { width: 360, height: 640 },
];

const STATIC_ROUTES = ['/about', '/contato', '/en/about', '/en/contato'];
const OWN_LAYOUT_ROUTES = [
  '/',
  '/en',
  '/branding',
  '/trabalhos',
  '/en/branding',
  '/en/trabalhos',
  '/showcase/a-leste',
  '/archive',
  '/colagens',
];

/** Pares de blocos de texto visíveis cujas caixas se cruzam (sem contar ancestral × descendente). */
async function overlappingTextBlocks(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const blocks = [...document.querySelectorAll<HTMLElement>('main p, main li, main h1, main h2')]
      .filter((el) => !el.closest('[aria-hidden="true"], .visually-hidden'))
      .filter((el) => (el.textContent ?? '').trim() !== '');
    // Caixa do texto (não do elemento): um `li` largo não conta como sobreposição. Num título do
    // `DynamicTitle`, só a parte na fonte de display: a inicial pixelada tem uma caixa de linha bem
    // mais alta que o desenho e invade a linha de baixo de propósito.
    const textBox = (el: HTMLElement) => {
      const range = document.createRange();
      range.selectNodeContents(el.querySelector('.dynamic-title__display') ?? el);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      return rects.length === 0
        ? null
        : {
            left: Math.min(...rects.map((r) => r.left)),
            top: Math.min(...rects.map((r) => r.top)),
            right: Math.max(...rects.map((r) => r.right)),
            bottom: Math.max(...rects.map((r) => r.bottom)),
          };
    };
    const boxes = blocks.map((el) => ({ el, box: textBox(el) }));
    const label = (el: HTMLElement) =>
      `${el.tagName} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
    const found: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (!a.box || !b.box || a.el.contains(b.el) || b.el.contains(a.el)) {
          continue;
        }
        // 1 px de folga: linhas vizinhas encostam sem se cobrir.
        const dx = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const dy = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (dx > 1 && dy > 1) {
          found.push(`${label(a.el)} × ${label(b.el)}`);
        }
      }
    }
    return found;
  });
}

/**
 * Elementos interativos visíveis fora da tela. Um elemento dentro de um contêiner que rola (o painel
 * do About, a trilha do Acervo) conta só se estiver fora do próprio contêiner também, porque a
 * rolagem dele o alcança. O link "pular para o conteúdo" só aparece com o foco: fica de fora.
 */
async function offscreenInteractive(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const scrolls = (el: Element) => {
      const s = getComputedStyle(el);
      return (
        (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight) ||
        (/(auto|scroll)/.test(s.overflowX) && el.scrollWidth > el.clientWidth)
      );
    };
    const reachableByScroll = (el: Element) => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        if (scrolls(p)) {
          return true;
        }
      }
      return false;
    };
    return [
      ...document.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])'
      ),
    ]
      .filter((el) => !el.matches('.skip-link'))
      .filter((el) => !el.closest('[aria-hidden="true"], [inert]'))
      .filter((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0;
      })
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1;
      })
      .filter((el) => !reachableByScroll(el))
      .map((el) => {
        const r = el.getBoundingClientRect();
        const text = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30);
        return `${el.tagName}.${el.className} "${text}" [${Math.round(r.left)}, ${Math.round(r.top)}, ${Math.round(r.right)}, ${Math.round(r.bottom)}]`;
      });
  });
}

for (const viewport of VIEWPORTS) {
  test.describe(`layout no celular ${viewport.width} × ${viewport.height} (#302)`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    for (const route of STATIC_ROUTES) {
      test(`${route}: nenhum texto sobreposto e nada interativo fora da tela`, async ({ page }) => {
        await page.goto(route);
        await page.evaluate(() => document.fonts.ready);
        expect(await overlappingTextBlocks(page)).toEqual([]);
        expect(await offscreenInteractive(page)).toEqual([]);
      });
    }

    for (const route of OWN_LAYOUT_ROUTES) {
      test(`${route}: nada interativo fora da tela`, async ({ page }) => {
        await page.goto(route);
        await page.evaluate(() => document.fonts.ready);
        expect(await offscreenInteractive(page)).toEqual([]);
      });
    }
  });
}
