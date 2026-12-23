import type { Locator, Page } from '@playwright/test';
import { openHomeMenu } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Rótulo empilhado "Trabalhos / Selecionados" (#264), na Home e no menu da flor.
 *
 * As duas linhas se sobrepõem de propósito (os halos se encostam, sem faixa branca), e o halo
 * dos ascendentes de "Selecionados" ("S", "l", "d") sobe até a base de "Trabalhos". Com a 2ª
 * linha inteira acima da 1ª, esse halo comia o "r"; com a 1ª acima, o halo dela comeria o topo
 * do "S". O teste mede por pixel: a tinta (pixels escuros) de cada linha, com a outra linha
 * escondida, tem de continuar escura com as duas visíveis.
 */

/** Pixels perdidos tolerados (antialias). Antes da correção, a 2×: 14 a 124, conforme a largura. */
const MAX_LOST = 3;

/** Escuro = tinta do texto (#1a1a1a e afins); halo verde, branco, rosa e fundo ficam bem acima. */
const DARK = 200;

/** Raio do `feMorphology` no markup, antes do `halo-title.ts` medir a fonte. */
const MARKUP_RADIUS = '10';

/**
 * Espera as fontes e o raio do halo das linhas de `link`: o `halo-title.ts` troca o raio do
 * markup pelo medido (sempre com duas casas, ex. `"10.00"`), depois do load das fontes.
 */
async function settle(page: Page, link: Locator) {
  await page.evaluate(() => document.fonts.ready);
  const morphs = link.locator('[data-halo-morph]');
  await expect(morphs).not.toHaveCount(0);
  await expect
    .poll(() => morphs.evaluateAll((els) => els.map((el) => el.getAttribute('radius'))), {
      message: 'raio do halo calculado pelo halo-title.ts',
    })
    .not.toContain(MARKUP_RADIUS);
}

/** Espera as transições de `link` (o pop do hover, o ghost) terminarem. */
async function settleTransitions(link: Locator) {
  await expect
    .poll(
      () =>
        link.evaluate(
          (el) =>
            el.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length
        ),
      { message: 'transições do hover terminadas' }
    )
    .toBe(0);
}

/**
 * Quantos pixels de tinta de `line` somem quando `other` aparece. As duas capturas são da caixa
 * da tinta de `line`, uma com `other` escondida e outra com as duas linhas.
 */
async function lostInk(page: Page, line: Locator, other: Locator): Promise<number> {
  const fill = line.locator('.halo-title__fill');
  const box = await fill.boundingBox();
  if (!box) {
    throw new Error('linha sem caixa');
  }
  const clip = { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 };
  const withBoth = (await page.screenshot({ clip, animations: 'disabled' })).toString('base64');
  await other.evaluate((el) => {
    (el as HTMLElement).style.visibility = 'hidden';
  });
  const alone = (await page.screenshot({ clip, animations: 'disabled' })).toString('base64');
  await other.evaluate((el) => {
    (el as HTMLElement).style.visibility = '';
  });

  return page.evaluate(
    async ({ alone, withBoth, dark }) => {
      const pixels = async (png: string) => {
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('canvas sem contexto 2d');
        }
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data;
      };
      const a = await pixels(alone);
      const b = await pixels(withBoth);
      let lost = 0;
      for (let i = 0; i < a.length; i += 4) {
        const inkAlone = a[i] + a[i + 1] + a[i + 2] < dark;
        const inkBoth = b[i] + b[i + 1] + b[i + 2] < dark;
        if (inkAlone && !inkBoth) {
          lost++;
        }
      }
      return lost;
    },
    { alone, withBoth, dark: DARK }
  );
}

/** As duas linhas mantêm a tinta inteira, nos dois sentidos. */
async function expectBothLinesIntact(page: Page, link: Locator, secondLine: string) {
  const first = link.locator(':scope > .halo-title').first();
  const second = link.locator(secondLine);
  expect(await lostInk(page, first, second), 'tinta de "Trabalhos" coberta').toBeLessThanOrEqual(
    MAX_LOST
  );
  expect(await lostInk(page, second, first), 'tinta de "Selecionados" coberta').toBeLessThanOrEqual(
    MAX_LOST
  );
}

test.describe('Trabalhos / Selecionados: halo não cobre a outra linha (#264)', () => {
  // A 1×, a perda em 1280px (o "r") fica em 3 ou 4 pixels, perto da tolerância.
  test.use({ deviceScaleFactor: 2 });

  for (const width of [1024, 1280]) {
    test(`Home, ${width}px: as duas linhas ficam inteiras`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'largura de desktop');
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/');
      const link = page.locator('.collage__nav-trabalhos');
      await settle(page, link);
      await link.scrollIntoViewIfNeeded();
      await expectBothLinesIntact(page, link, '.collage__nav-trabalhos-stacked');
    });

    // Halo do branco do site no rosa do About e rosa no fundo claro do Archive (#628).
    for (const path of ['/about', '/archive']) {
      test(`menu da flor, ${path}, ${width}px: as duas linhas ficam inteiras`, async ({
        page,
        isMobile,
      }) => {
        test.skip(isMobile, 'largura de desktop');
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        await page.locator('#nav-trigger').click();
        const drawer = page.locator('#nav-drawer');
        await expect(drawer).toHaveClass(/is-open/);
        // A abertura é um tween do GSAP (opacidade e x juntos), fora do `animations: 'disabled'`
        // da captura: opacidade 1 = tween terminado.
        await expect(drawer).toHaveCSS('opacity', '1');
        const link = page.locator('.nav-drawer__link--stacked');
        await settle(page, link);
        await expectBothLinesIntact(page, link, '.nav-drawer__trabalhos-stacked');
      });
    }
  }

  test('Home no celular: as duas linhas ficam inteiras', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'só no projeto mobile');
    await page.goto('/');
    const link = page.locator('.collage__nav-trabalhos');
    await settle(page, link);
    await link.scrollIntoViewIfNeeded();
    await expectBothLinesIntact(page, link, '.collage__nav-trabalhos-stacked');
  });

  test('Home no hover: as duas linhas sobem e continuam inteiras', async ({ page, isMobile }) => {
    test.skip(isMobile, 'hover de mouse');
    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto('/');
    // O menu aparece no estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);
    const link = page.locator('.collage__nav-trabalhos');
    await settle(page, link);
    await link.scrollIntoViewIfNeeded();
    const fills = link.locator('.halo-title__fill');
    const restY = await fills.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));

    await link.hover();
    // O ghost tracejado aparece no hover e não é tinta do texto: fora da medição.
    await page.addStyleTag({ content: '.halo-title__ghost { visibility: hidden !important; }' });
    // A transição pode ainda não ter começado logo depois do hover: primeiro as linhas sobem,
    // depois as transições terminam.
    await expect
      .poll(
        () =>
          fills.evaluateAll(
            (els, rest) => els.filter((el, i) => el.getBoundingClientRect().y < rest[i] - 1).length,
            restY
          ),
        { message: 'as duas linhas sobem no hover' }
      )
      .toBe(restY.length);
    await settleTransitions(link);
    await expectBothLinesIntact(page, link, '.collage__nav-trabalhos-stacked');
  });
});

/**
 * Posição das duas linhas aprovada pelo dono em testes locais. "Trabalhos" fica a −0.06 × letra nos
 * dois menus. Na Home (#510), "Selecionados" fica a −1 × letra e 18,75 px acima da base da 1ª linha.
 * No menu da flor (#799), o recuo e a distância são por idioma e em fator da letra: com os 18,75 px
 * da Home, a letra menor fazia as duas palavras se sobreporem.
 */
const FIRST_OFFSET = -0.06;
type ApprovedStack = { offset: number; gap: (token: number) => number };
const HOME_STACK: ApprovedStack = { offset: -1, gap: () => -18.75 };
const DRAWER_STACK: Record<string, ApprovedStack> = {
  '': { offset: -1.1, gap: (token) => -0.26 * token },
  '/en': { offset: -1.18, gap: (token) => -0.24 * token },
};

/**
 * Mede em px de layout (a Home fica num quadro escalado, #330): o deslocamento lateral da 1ª
 * linha contra a posição centrada dela no link e o deslocamento entre as linhas descontado o
 * centramento, os dois em fatores do token da letra, e a distância vertical entre a base da 1ª
 * linha e o topo da 2ª. Só a diferença entre as linhas não basta: `first = 0` e
 * `stack = −0.94` dariam o mesmo `−0.94`, com outro desenho (#532).
 */
async function stackGeometry(link: Locator, secondLine: string) {
  return link.evaluate((el, second) => {
    const probe = document.createElement('span');
    probe.style.cssText =
      'position:absolute;visibility:hidden;display:block;width:var(--nav-size-token)';
    el.appendChild(probe);
    const scale = el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth;
    // Larguras fracionárias (o `offsetWidth` arredonda para inteiro, e na flor o token é
    // fracionário): tudo pelo `getBoundingClientRect`, voltando para px de layout pela escala.
    const token = probe.getBoundingClientRect().width / scale;
    probe.remove();
    const first = el.querySelector(':scope > .halo-title') as HTMLElement;
    const stacked = el.querySelector(second) as HTMLElement;
    const a = first.getBoundingClientRect();
    const b = stacked.getBoundingClientRect();
    const w1 = a.width / scale;
    const w2 = b.width / scale;
    // Caixa de conteúdo do link (o `padding-left` reserva o hang da 2ª linha), em px de layout.
    const link = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    const insetLeft = Number.parseFloat(css.borderLeftWidth) + Number.parseFloat(css.paddingLeft);
    const insetRight =
      Number.parseFloat(css.borderRightWidth) + Number.parseFloat(css.paddingRight);
    const contentWidth = link.width / scale - insetLeft - insetRight;
    // Sem offset, a 1ª linha fica centrada na caixa de conteúdo: (C − w1) / 2.
    const firstShift = (a.left - link.left) / scale - insetLeft - (contentWidth - w1) / 2;
    // Flex em coluna centrado: sem offsets, a diferença das bordas esquerdas é (w1 − w2) / 2.
    const shift = (b.left - a.left) / scale - (w1 - w2) / 2;
    return {
      token,
      firstShift: firstShift / token,
      relativeShift: shift / token,
      gap: (b.top - a.bottom) / scale,
    };
  }, secondLine);
}

function expectApprovedStack(
  geo: { token: number; firstShift: number; relativeShift: number; gap: number },
  approved: ApprovedStack
) {
  expect(geo.token).toBeGreaterThan(0);
  expect(
    Math.abs(geo.firstShift - FIRST_OFFSET),
    `deslocamento de "Trabalhos" no link = ${geo.firstShift.toFixed(3)} × letra`
  ).toBeLessThan(0.02);
  expect(
    Math.abs(geo.relativeShift - (approved.offset - FIRST_OFFSET)),
    `deslocamento "Selecionados" − "Trabalhos" = ${geo.relativeShift.toFixed(3)} × letra`
  ).toBeLessThan(0.02);
  expect(geo.gap, 'distância vertical entre as linhas (px)').toBeCloseTo(
    approved.gap(geo.token),
    0
  );
}

test.describe('Trabalhos / Selecionados: posição aprovada (#510, #799)', () => {
  for (const prefix of ['', '/en']) {
    test(`Home${prefix || ' PT'}: linhas na posição aprovada`, async ({ page, isMobile }) => {
      test.skip(
        isMobile,
        'no celular retrato o menu da Home fica em coluna editorial centrada (#894)'
      );
      await page.goto(prefix || '/');
      const link = page.locator('.collage__nav-trabalhos');
      await settle(page, link);
      expectApprovedStack(await stackGeometry(link, '.collage__nav-trabalhos-stacked'), HOME_STACK);
    });

    test(`menu da flor${prefix || ' PT'}: linhas na posição aprovada (desktop)`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, 'no celular a coluna é centrada, acima da flor (#903)');
      await page.goto(`${prefix}/about`);
      await page.locator('#nav-trigger').click();
      const drawer = page.locator('#nav-drawer');
      await expect(drawer).toHaveClass(/is-open/);
      await expect(drawer).toHaveCSS('opacity', '1');
      const link = page.locator('.nav-drawer__link--stacked');
      await settle(page, link);
      expectApprovedStack(
        await stackGeometry(link, '.nav-drawer__trabalhos-stacked'),
        DRAWER_STACK[prefix]
      );
    });
  }
});

test.describe('NavDrawer no celular (#889, #903: acima da flor)', () => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 360, height: 640 },
  ]) {
    for (const prefix of ['', '/en']) {
      test(`${prefix || '/'}about (${viewport.width} × ${viewport.height}): abre acima da flor, sem sobreposição no item empilhado nem no item atual`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(`${prefix}/about`);
        await page.locator('#nav-trigger').click();
        const drawer = page.locator('#nav-drawer');
        await expect(drawer).toHaveClass(/is-open/);
        await expect(drawer).toHaveCSS('opacity', '1');

        const stackedLink = page.locator('.nav-drawer__link--stacked');
        await settle(page, stackedLink);
        // A coluna cresce do centro da flor (#903): mede só com ela parada.
        await settleTransitions(drawer.locator('nav'));

        const metrics = await page.evaluate(() => {
          const rect = (sel: string) => {
            const el = document.querySelector(sel);
            if (!el) {
              return null;
            }
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height };
          };
          const stackedLines = [
            ...document.querySelectorAll('.nav-drawer__link--stacked > .halo-title'),
          ].map((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height };
          });
          return {
            flower: rect('#nav-trigger'),
            drawer: rect('#nav-drawer'),
            corner: rect('.global-return'),
            current: rect('.nav-drawer__link--current'),
            archive: rect('.nav-drawer__link[data-nav-href="/archive"]'),
            stackedLines,
            heights: [...document.querySelectorAll('.nav-drawer__link')].map(
              (el) => el.getBoundingClientRect().height
            ),
          };
        });

        const { flower, drawer: drawerBox, corner, current, archive } = metrics;
        expect(flower).not.toBeNull();
        expect(drawerBox).not.toBeNull();
        expect(corner).not.toBeNull();
        expect(current).not.toBeNull();
        expect(archive).not.toBeNull();
        expect(metrics.stackedLines).toHaveLength(2);
        if (!flower || !drawerBox || !corner || !current || !archive) {
          return;
        }

        // Drawer abre acima da flor (#903), dentro da tela e fora dos controles do canto superior.
        expect(drawerBox.bottom).toBeLessThanOrEqual(flower.top);
        expect(drawerBox.top).toBeGreaterThan(corner.bottom);

        // Item atual não invade o item seguinte ("Archive").
        expect(current.bottom).toBeLessThanOrEqual(archive.top + 1);

        // "Trabalhos / Selecionados" e "Selected / Works" centrados entre si e sem colisão.
        const [first, second] = metrics.stackedLines;
        const centre = (line: typeof first) => (line.left + line.right) / 2;
        expect(Math.abs(centre(first) - centre(second))).toBeLessThanOrEqual(1);
        expect(second.top).toBeGreaterThanOrEqual(first.top + first.height * 0.7);

        // Todos os 6 itens com alvo de toque >= 44 px.
        expect(metrics.heights).toHaveLength(6);
        for (const h of metrics.heights) {
          expect(h).toBeGreaterThanOrEqual(44);
        }

        // Tinta intacta nas duas linhas do item empilhado.
        await expectBothLinesIntact(page, stackedLink, '.nav-drawer__trabalhos-stacked');
      });
    }
  }
});
