import type { Locator, Page } from '@playwright/test';
import { growList } from './fixtures/directory';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Listas de Branding e Trabalhos maiores que a tela (#469, decisão do dono de 18/11/2026). No
 * desktop a viewport é travada; quando a lista não cabe no quadro do Figma, só a lista rola,
 * dentro da própria área, e a página e o fundo do hover (a prévia do case, fixa) ficam parados.
 * A letra e o passo das linhas não mudam. Até o número de cases que cabe em qualquer tela do
 * desktop (7 nas duas listas desde a #719: uma linha a cada 96 do quadro, de baixo até a área da
 * flor do menu), nada muda: não há o que rolar. As linhas a mais são clonadas no DOM, porque a
 * lista é só CSS.
 */

type Rect = { top: number; bottom: number; left: number; right: number; height: number };

async function rowRects(rows: Locator): Promise<Rect[]> {
  return rows.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
    })
  );
}

/** Rolagem da página: o documento, o `body` e o `main` têm de ficar em 0. */
async function pageScroll(page: Page): Promise<number[]> {
  return page.evaluate(() => [
    window.scrollY,
    document.scrollingElement?.scrollTop ?? 0,
    document.body.scrollTop,
    document.getElementById('main-content')?.scrollTop ?? 0,
    document.getElementById('main-content')?.getBoundingClientRect().top ?? 0,
  ]);
}

async function bgRect(page: Page): Promise<Rect> {
  return page.locator('#global-bg-video').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height };
  });
}

/**
 * Pontos do texto da linha cobertos por outra coisa (os controles fixos do canto, por exemplo): a
 * 1/4 e a 1/2 da altura, da esquerda para a direita. Vazio = a linha está livre.
 */
async function coveredPoints(row: Locator): Promise<string[]> {
  return row.locator('.project-card__label').evaluate((label) => {
    const box = label.getBoundingClientRect();
    const trigger = label.closest('.video-hover-trigger') as HTMLElement;
    return [0.25, 0.5].flatMap((fy) =>
      [0.05, 0.5, 0.95]
        .map((fx) => ({ x: box.left + box.width * fx, y: box.top + box.height * fy }))
        .map(({ x, y }) => ({ x, y, hit: document.elementFromPoint(x, y) }))
        .filter(({ hit }) => !hit || !trigger.contains(hit))
        .map(({ x, y, hit }) => `${Math.round(x)},${Math.round(y)}: ${hit?.outerHTML.slice(0, 80)}`)
    );
  });
}

/**
 * Quanto a última linha pode ficar acima do fim da área no fim da rolagem. No Chromium, nada: o
 * que passa da linha (a caixa da letra pixelada, o halo) não estica a rolagem, mesmo sem o
 * `contain: layout` que a #721 tirou do link (ele desligava o `subgrid`). No Firefox, a caixa da
 * letra pixelada ainda pode esticar a rolagem uns px.
 */
function endTolerance(browserName: string, height: number): number {
  return browserName === 'chromium' ? 1 : (height * 10) / 96 + 1;
}

/** Passo das linhas no quadro do Figma (#719): cada linha é a área de hover inteira. */
const STEP = 96;

const LISTS = [
  // `fits`: quantos cases cabem em qualquer tela do desktop testada (o menor é o de 1280 × 720).
  { path: '/branding', fits: 7, grown: 12 },
  { path: '/trabalhos', fits: 7, grown: 12 },
] as const;

test.describe('Listas maiores que a tela: só a lista rola (#469)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'o quadro do Figma é o do desktop');
  });

  for (const list of LISTS) {
    for (const viewport of [
      { width: 1920, height: 1080 },
      { width: 1440, height: 900 },
      { width: 1280, height: 720 },
    ]) {
      test(`${list.path} em ${viewport.width} × ${viewport.height}: até ${list.fits} cases nada muda`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(list.path);
        await settlePage(page);
        const directory = page.locator('.directory');
        const rows = directory.locator(':scope > .video-hover-trigger');
        await expect(rows).toHaveCount(3);

        for (const count of [3, list.fits]) {
          await growList(page, count);
          await expect(rows).toHaveCount(count);
          await settlePage(page);

          // Não há o que rolar, e todas as linhas estão na tela.
          expect(await directory.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
          const before = await rowRects(rows);
          expect(before[0].top).toBeGreaterThanOrEqual(0);
          expect(before[count - 1].bottom).toBeLessThanOrEqual(viewport.height + 0.5);

          // A roda do mouse sobre a lista não move nada.
          const first = before[0];
          await page.mouse.move((first.left + first.right) / 2, (first.top + first.bottom) / 2);
          await page.mouse.wheel(0, 600);
          await page.waitForTimeout(150); // espera-fixa: o objeto do teste é a roda não rolar nada
          expect(await rowRects(rows)).toEqual(before);
          expect(await directory.evaluate((el) => el.scrollTop)).toBe(0);
          expect(await pageScroll(page)).toEqual([0, 0, 0, 0, 0]);
        }
      });
    }

    for (const viewport of [
      { width: 1920, height: 1080 },
      { width: 1280, height: 720 },
    ]) {
      test(`${list.path} com ${list.grown} cases em ${viewport.width} × ${viewport.height}: a lista rola, a página e o fundo do hover não`, async ({
        page,
        browserName,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(list.path);
        await settlePage(page);
        const directory = page.locator('.directory');
        const rows = directory.locator(':scope > .video-hover-trigger');
        const fontSize = () =>
          rows
            .first()
            .locator('.project-card__label')
            .evaluate((el) => getComputedStyle(el).fontSize);
        // Antes de crescer (o fixture, 3 cases): altura e passo das linhas, letra e base da lista.
        const fixture = await rowRects(rows);
        const fixtureFont = await fontSize();
        const height = fixture[0].height;
        const step = fixture[1].top - fixture[0].top;
        const base = fixture[fixture.length - 1].bottom;
        // O passo é o do Figma (96 do quadro), e a linha é o passo inteiro (#719).
        const u = Math.min(viewport.width / 1920, viewport.height / 1080);
        expect(Math.abs(step - STEP * u)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(height - step)).toBeLessThanOrEqual(0.5);

        await growList(page, list.grown);
        await expect(rows).toHaveCount(list.grown);
        await settlePage(page);

        await expect(directory).toHaveCSS('overflow-y', 'auto');
        const clientHeight = await directory.evaluate((el) => el.clientHeight);
        const start = await rowRects(rows);
        // Nenhuma linha começa acima da tela: o começo da lista está ao alcance. E a 1ª linha não
        // fica sob os controles fixos do canto superior direito (voltar, idioma, música; #539).
        expect(start[0].top).toBeGreaterThanOrEqual(-0.5);
        expect(await coveredPoints(rows.first())).toEqual([]);
        // A letra e o passo não mudam.
        expect(await fontSize()).toBe(fixtureFont);
        for (let i = 0; i < start.length; i++) {
          expect(
            Math.abs(start[i].height - height),
            `altura da linha ${i + 1}`
          ).toBeLessThanOrEqual(0.5);
          if (i > 0) {
            const rowStep = start[i].top - start[i - 1].top;
            expect(Math.abs(rowStep - step), `passo da linha ${i + 1}`).toBeLessThanOrEqual(0.5);
          }
        }

        // Hover numa linha: o fundo aparece. A roda sobre a lista rola a lista.
        const first = start[0];
        await page.mouse.move((first.left + first.right) / 2, (first.top + first.bottom) / 2);
        await expect(page.locator('#global-bg-video')).toHaveCSS('opacity', '1');
        const bgBefore = await bgRect(page);
        await page.mouse.wheel(0, 400);
        await expect.poll(() => directory.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        expect(await pageScroll(page)).toEqual([0, 0, 0, 0, 0]);
        expect(await bgRect(page)).toEqual(bgBefore);
        await expect(page.locator('#global-bg-video')).toHaveCSS('position', 'fixed');

        // No fim da rolagem a última linha termina na base da lista sem rolagem (55 do quadro
        // acima da borda de baixo, #719), porque a área que rola mantém a base no lugar.
        await page.mouse.wheel(0, 5000);
        await expect
          .poll(() => directory.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
          .toBeLessThanOrEqual(1);
        const end = await rowRects(rows);
        const last = end[end.length - 1];
        const target = base;
        expect(last.bottom).toBeLessThanOrEqual(target + 0.5);
        expect(target - last.bottom, 'fim da lista').toBeLessThanOrEqual(
          endTolerance(browserName, height)
        );
        expect(await pageScroll(page)).toEqual([0, 0, 0, 0, 0]);
        expect(await bgRect(page)).toEqual(bgBefore);

        // Teclado: o foco num link fora da área visível rola a lista até ele, não a página, e o
        // anel de foco (2 px a 3 px da linha) fica inteiro à vista. Com a lista no fim, o foco na
        // 2ª linha (acima da área); com a lista no começo, na penúltima (abaixo). O Chromium e o
        // Firefox centram a linha focada; quem rola só até a linha aparecer (`nearest`, como
        // leitores de tela e scripts) para no `scroll-margin-block`, e o anel continua à vista.
        const ring = 5;
        const nearest = async (index: number) => {
          await rows.nth(index).evaluate((el) => el.scrollIntoView({ block: 'nearest' }));
          return (await rowRects(rows))[index];
        };
        await rows.nth(1).focus();
        expect((await rowRects(rows))[1].top, 'anel de foco em cima').toBeGreaterThanOrEqual(ring);
        await directory.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
        });
        expect((await nearest(1)).top, 'anel em cima (nearest)').toBeGreaterThanOrEqual(ring);

        await directory.evaluate((el) => {
          el.scrollTop = 0;
        });
        await rows.nth(list.grown - 2).focus();
        expect(
          (await rowRects(rows))[list.grown - 2].bottom,
          'anel de foco embaixo'
        ).toBeLessThanOrEqual(clientHeight - ring);
        expect(await directory.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        await directory.evaluate((el) => {
          el.scrollTop = 0;
        });
        expect(
          (await nearest(list.grown - 2)).bottom,
          'anel embaixo (nearest)'
        ).toBeLessThanOrEqual(clientHeight - ring);
        expect(await pageScroll(page)).toEqual([0, 0, 0, 0, 0]);
      });
    }
  }
});
