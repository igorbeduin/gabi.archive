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

/** Se duas caixas se cruzam (encostar na borda não conta). */
function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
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

    // "Estudos / Trabalhos": Estudos com a tinta em x 1422 e y 443; a trajetória com a tinta em
    // y 582. "Trabalhos" inteiro na linha de baixo (#797): começa em x 1550, onde o T pixelado
    // começava no Figma, e a linha fica em y 496, a do "rabalhos" do Figma.
    const trajectory = page.locator('.about-panel__trajectory');
    const titles = trajectory.locator('.dynamic-title');
    await expectAt(titles.nth(0), 1422, 442);
    const workInitial = await boxOf(titles.nth(1).locator('.dynamic-title__pixel'));
    expect(Math.abs(workInitial.x - 1550), `x do T: ${workInitial.x}`).toBeLessThanOrEqual(
      TOLERANCE
    );
    const workRest = await boxOf(titles.nth(1).locator('.dynamic-title__display'));
    expect(Math.abs(workRest.y - 496), `y de "rabalhos": ${workRest.y}`).toBeLessThanOrEqual(
      TOLERANCE
    );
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
 * #797 (decisão do dono de 09/12/2026, que desfaz o encavalado da #773): "Trabalhos" (em EN, "Work")
 * vem inteiro numa linha só, abaixo de "Estudos", com a inicial pixelada colada ao resto da palavra,
 * como nos outros títulos. A inicial e o resto ficam na mesma linha e na mesma base de "Estudos", a
 * inicial antes do resto sem se cobrirem, e nenhuma parte encosta em "Estudos". O degrau da #773
 * fica na palavra inteira. Larguras do aceite: o MacBook da Gabi (1512 × 860, #704), 1440 × 900,
 * o quadro do Figma e o celular (390 e 320 px).
 */
for (const viewport of [
  { width: 1512, height: 860 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 390, height: 844 },
  { width: 320, height: 700 },
]) {
  for (const path of ['/about', '/en/about']) {
    test(`#797 segunda palavra inteira na linha de baixo em ${path} (${viewport.width} × ${viewport.height})`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      const titles = page.locator('.about-panel__trajectory .dynamic-title');
      const firstInitial = await boxOf(titles.nth(0).locator('.dynamic-title__pixel'));
      const first = await boxOf(titles.nth(0).locator('.dynamic-title__display'));
      const initial = await boxOf(titles.nth(1).locator('.dynamic-title__pixel'));
      const rest = await boxOf(titles.nth(1).locator('.dynamic-title__display'));
      const fontSize = await titles
        .nth(1)
        .locator('.dynamic-title__pixel')
        .evaluate((element) => Number.parseFloat(getComputedStyle(element).fontSize));

      // No quadro do Figma, a linha de baixo continua em y 496.
      if (viewport.width === 1920) {
        expect(Math.abs(rest.y - 496), `y do resto: ${rest.y} para 496`).toBeLessThanOrEqual(
          TOLERANCE
        );
      }

      // Mesma linha: as caixas da inicial e do resto se sobrepõem na vertical. É uma checagem
      // grossa: a caixa da letra pixelada é mais alta que a do resto, e a sobreposição fica entre
      // 82% e 86% no layout certo, e no encavalado da #773 ficava em torno de 80% (a inicial subia só
      // ~0,2em).
      const overlap =
        Math.min(initial.y + initial.height, rest.y + rest.height) - Math.max(initial.y, rest.y);
      expect(overlap, 'a inicial e o resto na mesma linha').toBeGreaterThanOrEqual(
        0.8 * Math.min(initial.height, rest.height)
      );
      // A prova principal de que estão na mesma linha: a mesma base de "Estudos" (o mesmo desnível
      // inicial → resto do título de cima, ±1 px).
      expect(
        Math.abs(initial.y - rest.y - (firstInitial.y - first.y)),
        'a inicial na mesma base que a de "Estudos"'
      ).toBeLessThanOrEqual(1);

      // A inicial antes do resto, colada a ele, sem cobri-lo. A faixa de ±0,05em do vão vem do
      // `margin-right: -0.04em` da inicial em `DynamicTitle.styles.scss`, a sobreposição
      // intencional de todos os títulos, com folga de 0,01em.
      expect(initial.x, 'a inicial antes do resto').toBeLessThan(rest.x);
      const gap = rest.x - (initial.x + initial.width);
      expect(gap, 'o resto não fica embaixo da inicial').toBeGreaterThanOrEqual(-0.05 * fontSize);
      expect(gap, 'o resto colado à inicial').toBeLessThanOrEqual(0.05 * fontSize);

      // Nenhuma parte encosta em "Estudos": nenhuma caixa da segunda palavra cruza uma da primeira,
      // e as duas ficam abaixo do "studos".
      for (const [lower, lowerName] of [
        [initial, 'a inicial'],
        [rest, 'o resto'],
      ] as const) {
        for (const [upper, upperName] of [
          [firstInitial, 'a inicial de "Estudos"'],
          [first, '"studos"'],
        ] as const) {
          expect(intersects(lower, upper), `${lowerName} não cruza ${upperName}`).toBe(false);
        }
        expect(lower.y, `${lowerName} abaixo de "studos"`).toBeGreaterThanOrEqual(
          first.y + first.height
        );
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
