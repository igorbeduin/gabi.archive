import type { Page } from '@playwright/test';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #903 — no celular em retrato, a flor do menu fica embaixo, no centro, e o menu abre em coluna acima
 * dela, com a tela inteira desfocada como no Acervo. Fora desse corte (desktop, tablet, celular
 * deitado e janela baixa), a flor continua no canto superior esquerdo. O conteúdo que não pode ficar
 * sob a flor está no `nav-flower-clearance.spec.ts`.
 */

const PORTRAIT = [
  { width: 390, height: 844 },
  { width: 320, height: 480 },
  { width: 768, height: 1024 },
];

/** Um pixel fora do corte por cada lado, e os tamanhos em que a flor já ficava em cima. */
const FLOWER_ON_TOP = [
  { width: 1512, height: 860, why: 'desktop' },
  { width: 769, height: 1024, why: 'um pixel mais largo que o corte' },
  { width: 667, height: 375, why: 'celular deitado' },
  { width: 700, height: 600, why: 'janela pequena deitada' },
  { width: 320, height: 479, why: 'um pixel mais baixa que o corte' },
];

/** `$gutter`: clamp(16px, 2vw, 32px). */
const gutter = (width: number) => Math.min(Math.max(0.02 * width, 16), 32);

async function box(page: Page, selector: string) {
  const rect = await page.locator(selector).boundingBox();
  if (!rect) {
    throw new Error(`${selector} sem caixa`);
  }
  return { ...rect, right: rect.x + rect.width, bottom: rect.y + rect.height };
}

async function openMenu(page: Page) {
  await page.locator('#nav-trigger').click();
  await expect(page.locator('#nav-drawer')).toHaveCSS('opacity', '1');
  // A coluna cresce do centro da flor: espera a transição dela.
  await expect(page.locator('#nav-drawer nav')).toHaveCSS('transform', 'none');
  await page.mouse.move(0, 0);
}

/** O desfoque atrás do menu: o `::before` do `.nav-menu-wrapper`. */
const veil = (page: Page) =>
  page.locator('.nav-menu-wrapper').evaluate((el) => {
    const style = getComputedStyle(el, '::before');
    return {
      content: style.content,
      blur: style.backdropFilter,
      background: style.backgroundColor,
      visibility: style.visibility,
      opacity: style.opacity,
      width: Number.parseFloat(style.width),
      height: Number.parseFloat(style.height),
    };
  });

test.describe('Flor embaixo no celular em retrato (#903)', () => {
  for (const viewport of PORTRAIT) {
    test.describe(`${viewport.width} × ${viewport.height}`, () => {
      test.use({ viewport });

      for (const prefix of ['', '/en']) {
        test(`${prefix}/archive: flor no centro de baixo e menu em coluna acima dela`, async ({
          page,
        }) => {
          await page.goto(`${prefix}/archive`);
          const flower = await box(page, '#nav-trigger');
          expect(flower.x + flower.width / 2).toBeCloseTo(viewport.width / 2, 0);
          expect(flower.bottom).toBeCloseTo(viewport.height - gutter(viewport.width), 0);

          await openMenu(page);
          const items = await page.locator('.nav-drawer__item').evaluateAll((els) =>
            els.map((el) => {
              const { left, right, top, bottom } = el.getBoundingClientRect();
              return { left, right, top, bottom };
            })
          );
          expect(items).toHaveLength(6);
          for (const [i, item] of items.entries()) {
            expect((item.left + item.right) / 2, `item ${i} no centro`).toBeCloseTo(
              viewport.width / 2,
              0
            );
            expect(item.top, `item ${i} dentro da tela`).toBeGreaterThanOrEqual(0);
            if (i > 0) {
              expect(item.top, `item ${i} abaixo do anterior`).toBeGreaterThanOrEqual(
                items[i - 1].bottom
              );
            }
          }
          // 16 px (`$nav-flower-clearance`) entre a coluna e o botão da flor.
          expect(flower.y - items[5].bottom).toBeCloseTo(16, 0);
        });
      }
    });
  }

  test.describe('Desfoque da tela', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('cobre a tela e os ícones do canto, com o blur do Acervo, e some ao fechar', async ({
      page,
    }) => {
      await page.goto('/archive');
      await settlePage(page);
      expect((await veil(page)).visibility).toBe('hidden');

      await openMenu(page);
      await expect.poll(async () => (await veil(page)).opacity).toBe('1');
      const open = await veil(page);
      expect(open.content).not.toBe('none');
      expect(open.visibility).toBe('visible');
      expect([open.width, open.height]).toEqual([390, 844]);
      expect(open.background).toBe('rgba(0, 0, 0, 0)');
      const lightboxBlur = await page
        .locator('[data-archive-lightbox]')
        .evaluate((el) => getComputedStyle(el).backdropFilter);
      expect(open.blur).toBe(lightboxBlur);
      expect(open.blur).toContain('blur(');

      // Quem está por cima em cada ponto: o desfoque sobre a casinha; a flor e os itens sobre ele.
      const onTop = await page.evaluate(() => {
        const at = (selector: string) => {
          const r = document.querySelector(selector)?.getBoundingClientRect();
          return r && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        };
        return {
          home: at('#home-button')?.className,
          flower: Boolean(at('#nav-trigger')?.closest('#nav-trigger')),
          item: Boolean(
            at('.nav-drawer__link[data-nav-href="/contato"]')?.closest('.nav-drawer__link')
          ),
        };
      });
      expect(onTop).toEqual({ home: 'nav-menu-wrapper', flower: true, item: true });

      await page.keyboard.press('Escape');
      await expect.poll(async () => (await veil(page)).visibility).toBe('hidden');
    });

    test('tocar no fundo só fecha o menu: a peça do Acervo atrás dele não abre', async ({
      page,
    }) => {
      await page.goto('/archive');
      await settlePage(page);
      // Um ponto com uma peça, fora da coluna do menu e da flor.
      const point = { x: 60, y: 300 };
      const isPiece = () =>
        page.evaluate(
          ({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.archive-item')),
          point
        );
      expect(await isPiece(), 'há uma peça no ponto').toBe(true);

      await openMenu(page);
      await page.mouse.click(point.x, point.y);
      await expect(page.locator('#nav-trigger')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('[data-archive-lightbox]')).not.toHaveAttribute('open', /.*/);
      // Fechado, o desfoque sai do caminho do toque.
      await expect.poll(isPiece).toBe(true);
    });

    test('o toque no fundo fecha o menu mesmo sem chegar ao document (Safari do iPhone)', async ({
      page,
    }) => {
      await page.goto('/archive');
      await openMenu(page);
      // O Safari do iPhone não gera `click` para um listener que só existe no `document`: barrar a
      // propagação acima do menu deixa valer só o listener do próprio fundo.
      await page
        .locator('.global-nav')
        .evaluate((el) => el.addEventListener('click', (event) => event.stopPropagation()));
      await page.mouse.click(60, 300);
      await expect(page.locator('#nav-trigger')).toHaveAttribute('aria-expanded', 'false');
    });

    test('no About, o texto não é desfocado duas vezes', async ({ page }) => {
      await page.goto('/about');
      await openMenu(page);
      await expect(page.locator('.about-panel')).toHaveCSS('filter', 'none');
    });

    test('com movimento reduzido, a coluna abre sem crescer da flor', async ({ page }) => {
      const nav = page.locator('#nav-drawer nav');
      /** Duração, em segundos, da transição da coluna com o menu aberto. */
      const openDuration = async () => {
        await page.locator('#nav-trigger').click();
        await expect(page.locator('body')).toHaveAttribute('data-nav-open', 'true');
        return nav.evaluate((el) => Number.parseFloat(getComputedStyle(el).transitionDuration));
      };

      // Sem a preferência, a coluna cresce da flor em 0,5 s: é essa a duração que a regra zera.
      await page.goto('/archive');
      await expect(nav).toHaveCSS('transform', 'matrix(0.15, 0, 0, 0.15, 0, 0)');
      expect(await openDuration()).toBe(0.5);

      // Com a preferência, a regra global de movimento reduzido alcança a coluna. Mede a duração, e
      // não um prazo depois do clique: numa máquina lenta a página desenha poucos quadros nele (#909).
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/archive');
      await expect(nav).toHaveCSS('transform', 'matrix(0.15, 0, 0, 0.15, 0, 0)');
      expect(await openDuration()).toBeLessThan(0.001);
      await expect(nav).toHaveCSS('transform', 'none');
    });
  });
});

test.describe('Fora do celular em retrato, a flor continua em cima à esquerda (#903)', () => {
  for (const { width, height, why } of FLOWER_ON_TOP) {
    test(`${width} × ${height} (${why})`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/archive');
      const flower = await box(page, '#nav-trigger');
      expect(flower.x).toBeCloseTo(gutter(width), 0);
      expect(flower.y).toBeCloseTo(gutter(width), 0);

      await openMenu(page);
      const drawer = await box(page, '#nav-drawer');
      // À direita da flor (linha ou coluna) ou abaixo dela, nunca acima.
      expect(drawer.x >= flower.right || drawer.y >= flower.bottom).toBe(true);
      expect((await veil(page)).content).toBe('none');
    });
  }
});
