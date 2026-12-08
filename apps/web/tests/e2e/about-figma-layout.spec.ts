import type { Locator } from '@playwright/test';
import { ABOUT_CLIENTS_MAX, CLIENTS_ONE_COLUMN_MAX } from '../../src/lib/about-clients';
import { expect, test } from './fixtures/test';

/**
 * Layout do "Sobre mim" como no Figma (tela `SOBREMIM`, nó `1:176`, #353), num quadro de 1920 × 1080.
 * #773: posições, espaço título → lista e "Estudos / Trabalhos" medidos no print do Figma de
 * 2026-12-08, com a tolerância de ±8 px do aceite. O print dá a tinta das letras; os números abaixo
 * são as caixas dos elementos, com a diferença tinta → caixa medida no build (ex.: a tinta da lista
 * começa ~9 px abaixo da caixa do item).
 */

const TOLERANCE = 8;

/**
 * Folga mínima entre o fim da lista de Clientes e o texto do rodapé (~24 px, decisão do dono na
 * #359). A mesma nos dois lados de cada máximo (#596): N cabem com ela, N+1 já não.
 */
const FOOTER_CLEARANCE = 24;

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('elemento sem caixa');
  }
  return box;
}

async function expectAt(locator: Locator, x: number, y: number): Promise<void> {
  const box = await boxOf(locator);
  expect(Math.abs(box.x - x), `x de ${box.x} para ${x}`).toBeLessThanOrEqual(TOLERANCE);
  expect(Math.abs(box.y - y), `y de ${box.y} para ${y}`).toBeLessThanOrEqual(TOLERANCE);
}

/** x em que começa o texto de um elemento (o recuo por `padding` não conta como texto). */
async function textLeft(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().left;
  });
}

test.describe('Sobre mim como no Figma (#353, #773)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'o quadro do Figma é o do desktop');
  });

  test('blocos nas posições e tamanhos do Figma, sem linha divisória', async ({ page }) => {
    await page.goto('/about');
    await page.evaluate(() => document.fonts.ready);

    // Bloco da esquerda: tinta em x 235 e y 347 no Figma; uma linha em branco (38 px) entre os
    // parágrafos; o degrau de "Aprecio muito / experimentar novas / formas de criar." com a tinta
    // em x 270, 360 e 509.
    const manifesto = page.locator('.about-panel__manifesto');
    await expectAt(manifesto, 235, 338);
    await expect(manifesto).toHaveCSS('font-size', '28px');
    const blocks = page.locator('.about-panel__block');
    await expectAt(blocks.nth(1), 235, 452);
    await expectAt(blocks.nth(2), 235, 604);
    const staggerLines = page.locator('.about-panel__stagger-line');
    for (const [index, x] of [270, 359, 508].entries()) {
      const left = await textLeft(staggerLines.nth(index));
      expect(Math.abs(left - x), `degrau ${index + 1}: x de ${left} para ${x}`).toBeLessThanOrEqual(
        TOLERANCE
      );
    }
    const clients = page.locator('.about-panel__clients');
    // Sem invadir a coluna de Clientes.
    const manifestoBox = await boxOf(manifesto);
    expect(manifestoBox.x + manifestoBox.width).toBeLessThan(911);

    // Clientes: título com a tinta em x 911 e y 132, lista em y 214.
    const clientsTitle = clients.locator('.dynamic-title');
    await expectAt(clientsTitle, 911, 137);
    await expect(clients.locator('.dynamic-title__display')).toHaveCSS('font-size', '48px');
    await expectAt(clients.locator('li').first(), 914, 205);
    await expect(clients.locator('.about-panel__list')).toHaveCSS('font-size', '24px');

    // Branding: título com a tinta em x 1428 e y 135, lista em y 213.
    const branding = page.locator('.about-panel__branding');
    await expectAt(branding.locator('.dynamic-title'), 1431, 137);
    await expectAt(branding.locator('li').first(), 1431, 205);

    // Espaço título → lista. No print do Figma, ~35 px da base do título à tinta da lista (antes,
    // ~55 px). Em caixas, isso dá 20 px do fim do título ao primeiro item, que sai da altura do
    // título no CSS (`figma-u(68)`): esta conta guarda contra uma regressão nessa altura, mesmo que
    // as posições acima ainda caibam na tolerância.
    for (const column of [clients, branding]) {
      const title = await boxOf(column.locator('.dynamic-title__display'));
      const item = await boxOf(column.locator('li').first());
      expect(Math.abs(item.y - (title.y + title.height) - 20)).toBeLessThanOrEqual(4);
    }

    // "Estudos / Trabalhos": Estudos com a tinta em x 1422 e y 443; "rabalhos" com a tinta em
    // x 1531 e y 502; o T pixelado em x 1550 e y 474; a trajetória com a tinta em y 582.
    const trajectory = page.locator('.about-panel__trajectory');
    const titles = trajectory.locator('.dynamic-title');
    await expectAt(titles.nth(0), 1422, 442);
    await expectAt(titles.nth(1).locator('.dynamic-title__display'), 1530, 496);
    await expectAt(titles.nth(1).locator('.dynamic-title__pixel'), 1550, 486);
    const jobs = page.locator('.about-panel__jobs');
    await expectAt(jobs.locator('li').first(), 1431, 578);
    const work = await boxOf(titles.nth(1).locator('.dynamic-title__display'));
    const firstJob = await boxOf(jobs.locator('li').first());
    expect(Math.abs(firstJob.y - (work.y + work.height) - 34)).toBeLessThanOrEqual(4);
    await expect(jobs).toHaveCSS('font-size', '24px');
    await expect(jobs.locator('.about-panel__job-title').first()).toHaveCSS('font-weight', '700');

    // Rodapé com a tinta em y 1024 no Figma.
    const footer = page.locator('.about-panel__footer');
    await expectAt(footer.locator('> *').first(), 37, 1015);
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
      // As duas colunas ficam na largura da coluna de Clientes (até antes de Branding, x 1431).
      const listBox = await clients.locator('ul').boundingBox();
      expect((listBox?.x ?? 0) + (listBox?.width ?? 0)).toBeLessThan(1431);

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

/**
 * #773: no Figma, a inicial pixelada da segunda palavra ("T" de "Trabalhos"; em EN, "W" de "Work")
 * fica encavalada entre as duas linhas: sobe sobre a linha de cima, em cima do fim da primeira
 * palavra, e o resto da palavra ("rabalhos") começa na linha de baixo, sob a inicial. Em EN, o resto
 * ("ork") começa logo depois do W, que é largo. Antes, a palavra vinha inteira e limpa na linha de
 * baixo.
 */
for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 390, height: 844 },
]) {
  for (const path of ['/about', '/en/about']) {
    test(`#773 inicial da segunda palavra encavalada em ${path} (${viewport.width} px)`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const titles = page.locator('.about-panel__trajectory .dynamic-title');
      const first = await boxOf(titles.nth(0).locator('.dynamic-title__display'));
      const initial = await boxOf(titles.nth(1).locator('.dynamic-title__pixel'));
      const rest = await boxOf(titles.nth(1).locator('.dynamic-title__display'));
      const fontSize = await titles
        .nth(1)
        .locator('.dynamic-title__pixel')
        .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));

      // No quadro do Figma, a inicial (T ou W) na mesma caixa, em x 1550 e y 486, e o resto da
      // palavra na linha de baixo, em y 496: prova o `top` da inicial nos dois idiomas.
      if (viewport.width === 1920) {
        await expectAt(titles.nth(1).locator('.dynamic-title__pixel'), 1550, 486);
        expect(Math.abs(rest.y - 496), `y do resto: ${rest.y} para 496`).toBeLessThanOrEqual(
          TOLERANCE
        );
      }

      // A inicial sobe: fica pelo menos 0,15em acima do resto da palavra (no Figma, 10 px de 48)...
      expect(initial.y, 'a inicial sobe acima do resto da palavra').toBeLessThanOrEqual(
        rest.y - 0.15 * fontSize
      );
      // ...e entra na linha da primeira palavra...
      expect(initial.y, 'a inicial sobe sobre a primeira linha').toBeLessThan(
        first.y + first.height
      );
      // ...em cima do fim dela...
      expect(initial.x, 'a inicial começa antes do fim da primeira palavra').toBeLessThan(
        first.x + first.width
      );
      expect(
        initial.x + initial.width,
        'a inicial passa do fim da primeira palavra'
      ).toBeGreaterThan(first.x + first.width);
      // ...e o resto da palavra fica na linha de baixo.
      expect(rest.y, 'o resto da palavra fica na linha de baixo').toBeGreaterThanOrEqual(
        first.y + first.height - 1
      );
      if (path === '/about') {
        // "rabalhos" começa sob o T, como no Figma, e passa dele.
        expect(rest.x, 'o resto começa sob a inicial').toBeLessThan(initial.x);
        expect(rest.x + rest.width, 'o resto passa da inicial').toBeGreaterThan(
          initial.x + initial.width
        );
      } else {
        // O W de "Work" é largo e cobriria "ork": o resto começa logo depois dele.
        const gap = rest.x - (initial.x + initial.width);
        expect(Math.abs(gap), 'o resto começa logo depois da inicial').toBeLessThanOrEqual(4);
      }
    });
  }
}

test('#773 sem rolagem lateral em 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const path of ['/about', '/en/about']) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.ready);
    const overflow = await page.evaluate(() => {
      const panel = document.querySelector('.about-panel');
      const right = Math.max(
        ...[...document.querySelectorAll('.about-panel *')].map(
          (element) => element.getBoundingClientRect().right
        )
      );
      return {
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        panel: panel ? panel.scrollWidth - panel.clientWidth : Number.NaN,
        right,
      };
    });
    expect(overflow.page, `${path}: rolagem lateral da página`).toBeLessThanOrEqual(0);
    expect(overflow.panel, `${path}: rolagem lateral do painel`).toBeLessThanOrEqual(0);
    expect(overflow.right, `${path}: nada passa da borda direita`).toBeLessThanOrEqual(320);
  }
});
