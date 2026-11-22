import type { Locator } from '@playwright/test';
import { ABOUT_CLIENTS_MAX, CLIENTS_ONE_COLUMN_MAX } from '../../src/lib/about-clients';
import { expect, test } from './fixtures/test';

/**
 * Layout do "Sobre mim" como no Figma (tela `SOBREMIM`, nó `1:176`, #353). As medidas são as da
 * issue, em px num quadro de 1920 × 1080, com a tolerância de ~10 px do aceite.
 */

const TOLERANCE = 10;

/**
 * Folga mínima entre o fim da lista de Clientes e o texto do rodapé (~24 px, decisão do dono na
 * #359). A mesma nos dois lados de cada máximo (#596): N cabem com ela, N+1 já não.
 */
const FOOTER_CLEARANCE = 24;

async function topLeft(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('elemento sem caixa');
  }
  return { x: box.x, y: box.y };
}

async function expectAt(locator: Locator, x: number, y: number): Promise<void> {
  const box = await topLeft(locator);
  expect(Math.abs(box.x - x), `x de ${box.x} para ${x}`).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(box.y - y), `y de ${box.y} para ${y}`).toBeLessThanOrEqual(TOLERANCE);
}

test.describe('Sobre mim como no Figma (#353)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'o quadro do Figma é o do desktop');
  });

  test('blocos nas posições e tamanhos do Figma, sem linha divisória', async ({ page }) => {
    await page.goto('/about');

    const manifesto = page.locator('.about-panel__manifesto');
    await expectAt(manifesto, 299, 321);
    await expect(manifesto).toHaveCSS('font-size', '28px');
    const clients = page.locator('.about-panel__clients');
    // Sem invadir a coluna de Clientes.
    const manifestoBox = await manifesto.boundingBox();
    expect((manifestoBox?.x ?? 0) + (manifestoBox?.width ?? 0)).toBeLessThan(974);
    await expectAt(clients.locator('.dynamic-title'), 974, 100);
    await expect(clients.locator('.dynamic-title__display')).toHaveCSS('font-size', '48px');
    await expectAt(clients.locator('li').first(), 978, 188);
    await expect(clients.locator('.about-panel__list')).toHaveCSS('font-size', '24px');

    const branding = page.locator('.about-panel__branding');
    await expectAt(branding.locator('.dynamic-title'), 1495, 100);
    await expectAt(branding.locator('li').first(), 1495, 188);

    // "Estudos / Trabalhos" em duas linhas, em degrau.
    const titles = page.locator('.about-panel__trajectory .dynamic-title');
    await expectAt(titles.nth(0), 1486, 405);
    await expectAt(titles.nth(1), 1551, 457);
    const jobs = page.locator('.about-panel__jobs');
    await expectAt(jobs.locator('li').first(), 1495, 561);
    await expect(jobs).toHaveCSS('font-size', '24px');
    await expect(jobs.locator('.about-panel__job-title').first()).toHaveCSS('font-weight', '700');

    const footer = page.locator('.about-panel__footer');
    await expectAt(footer.locator('> *').first(), 37, 1011);
    await expect(footer).toHaveCSS('font-size', '28px');

    await expect(page.locator('.about-panel__rule')).toHaveCount(0);
  });

  // #359: a lista de Clientes não passa por baixo do rodapé. O SSR liga a classe de duas
  // colunas acima de N (`@lib/about-clients`, provado em `tests/unit/about-clients.test.ts`); o
  // banco dos E2E tem 23 clientes, então os casos com outra contagem refazem a lista no DOM.
  // #468: N é o máximo de verdade (N cabem em uma coluna e N+1 não caberiam) e, em duas colunas,
  // a continuação de um nome que quebra recua. #596: em duas colunas cabem até 42 (o limite do
  // admin) e 43 já não.
  for (const path of ['/about', '/en/about']) {
    test(`Clientes em uma coluna até N e em duas até 42, sem cruzar o rodapé (${path})`, async ({
      page,
    }) => {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const clients = page.locator('.about-panel__clients');
      const items = clients.locator('li');
      const footerTop = async () =>
        (await page.locator('.about-panel__footer > *').first().boundingBox())?.y ?? 0;
      const layout = () =>
        items.evaluateAll((lis) => {
          const boxes = lis.map((li) => li.getBoundingClientRect());
          return {
            columns: new Set(boxes.map((box) => Math.round(box.x))).size,
            bottom: Math.max(...boxes.map((box) => box.bottom)),
          };
        });
      await expect(items).toHaveCount(23);
      // Os nomes do banco, lidos uma vez: cada `fill` parte deles, não da lista do `fill` anterior.
      const names = await items.allTextContents();
      // Refaz a lista com `count` clientes, repetindo os nomes do banco, e liga ou não as duas
      // colunas. Clones de um item do SSR, para levar o atributo de escopo do CSS do Astro.
      const fill = (count: number, twoColumns: boolean, extra?: string) =>
        clients.evaluate(
          (element, args) => {
            const list = element.querySelector('ul');
            const template = list?.firstElementChild;
            if (!list || !template) {
              throw new Error('lista de Clientes vazia');
            }
            const lis = Array.from({ length: args.count }, (_, i) => {
              const li = template.cloneNode() as HTMLElement;
              li.textContent =
                args.extra && i === args.count - 1
                  ? args.extra
                  : (args.names[i % args.names.length] ?? '');
              return li;
            });
            list.replaceChildren(...lis);
            element.classList.toggle('about-panel__clients--two-columns', args.twoColumns);
          },
          { count, twoColumns, extra, names }
        );

      await expect(clients).not.toHaveClass(/about-panel__clients--two-columns/);
      const ssr = await layout();
      expect(ssr.columns).toBe(1);
      expect(ssr.bottom).toBeLessThanOrEqual((await footerTop()) - FOOTER_CLEARANCE);

      // N cabem em uma coluna; N+1 já não caberiam (passam da folga).
      await fill(CLIENTS_ONE_COLUMN_MAX, false);
      const atMax = await layout();
      expect(atMax.columns).toBe(1);
      expect(atMax.bottom).toBeLessThanOrEqual((await footerTop()) - FOOTER_CLEARANCE);
      await fill(CLIENTS_ONE_COLUMN_MAX + 1, false);
      const overMax = await layout();
      expect(overMax.columns).toBe(1);
      expect(overMax.bottom).toBeGreaterThan((await footerTop()) - FOOTER_CLEARANCE);

      // N+1 em duas colunas, com um nome longo no fim.
      await fill(CLIENTS_ONE_COLUMN_MAX + 1, true, 'Casa de Biscoitos Mineiros Extra, Brasil');
      await expect(items).toHaveCount(CLIENTS_ONE_COLUMN_MAX + 1);
      const twoColumns = await layout();
      expect(twoColumns.columns).toBe(2);
      expect(twoColumns.bottom).toBeLessThan(await footerTop());
      // As duas colunas ficam na largura da coluna de Clientes (até antes de Branding, x 1495).
      const listBox = await clients.locator('ul').boundingBox();
      expect((listBox?.x ?? 0) + (listBox?.width ?? 0)).toBeLessThanOrEqual(1435 + TOLERANCE);

      // Nome que quebra: as linhas de continuação começam à direita da primeira (recuo de
      // 1em = 24 px), para não parecerem outro cliente.
      const wrapped = await items.evaluateAll((lis) =>
        lis.flatMap((li) => {
          const range = document.createRange();
          range.selectNodeContents(li);
          const lines = [...range.getClientRects()];
          if (lines.length < 2) {
            return [];
          }
          const first = lines[0]?.left ?? 0;
          return [Math.min(...lines.slice(1).map((line) => line.left)) - first];
        })
      );
      expect(wrapped.length).toBeGreaterThan(0);
      for (const indent of wrapped) {
        expect(indent).toBeGreaterThanOrEqual(20);
      }

      // A primeira linha de cada nome começa na borda esquerda do `li` (o recuo só empurra as
      // continuações): um nome que não quebra fica no mesmo x de antes do recuo.
      const firstLineOffsets = await items.evaluateAll((lis) =>
        lis.map((li) => {
          const range = document.createRange();
          range.selectNodeContents(li);
          return (range.getClientRects()[0]?.left ?? Number.NaN) - li.getBoundingClientRect().left;
        })
      );
      expect(firstLineOffsets).toHaveLength(CLIENTS_ONE_COLUMN_MAX + 1);
      for (const offset of firstLineOffsets) {
        expect(Math.abs(offset)).toBeLessThan(1);
      }

      // #596: o máximo do admin cabe em duas colunas, com a mesma folga, e um a mais já não.
      await fill(ABOUT_CLIENTS_MAX, true);
      const atTwoColumnsMax = await layout();
      expect(atTwoColumnsMax.columns).toBe(2);
      expect(atTwoColumnsMax.bottom).toBeLessThanOrEqual((await footerTop()) - FOOTER_CLEARANCE);

      await fill(ABOUT_CLIENTS_MAX + 1, true);
      const overTwoColumnsMax = await layout();
      expect(overTwoColumnsMax.columns).toBe(2);
      expect(overTwoColumnsMax.bottom).toBeGreaterThan((await footerTop()) - FOOTER_CLEARANCE);
    });
  }

  test('com o menu aberto, o conteúdo fica desfocado', async ({ page }) => {
    await page.goto('/about');
    const panel = page.locator('.about-panel');
    await expect(panel).toHaveCSS('filter', 'none');

    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-trigger')).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toHaveCSS('filter', /blur\(/);

    await page.keyboard.press('Escape');
    await expect(panel).toHaveCSS('filter', 'none');
  });
});
