import { expectMusicState, flowerReserveEnd, type MusicMode, mockMusic } from './fixtures/corner';
import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * Ícones do canto superior direito (#539): voltar com seta pixel, casinha da Home (#707), globo de
 * idioma com a sigla e alto-falante da música, numa linha só. Prova a ordem e o alinhamento da
 * fileira, o canto sem buraco quando a música some, os estados do alto-falante (ondas e ×), a troca
 * da sigla no hover e no foco, o corte da tela estreita (só a seta, fora da área da flor, #364) e os
 * alvos de toque: 44 px acima de `$corner-row-compact-max` e 24 px até ele (#707, decisão do dono).
 */

/** Larguras medidas dos cortes (`packages/styles/_variables.scss`). */
const CORNER_ROW_FULL_MIN = 389; // `$corner-row-full-min`
const CORNER_ROW_COMPACT_MAX = 374; // `$corner-row-compact-max` (#707)

const player = (page: Page) => page.locator('[data-music-player]');
const back = (page: Page) => page.locator('#return-button');
const home = (page: Page) => page.locator('#home-button');
const locale = (page: Page) => page.locator('[data-locale-switch] a[data-locale-option]');
const toggle = (page: Page) => page.locator('[data-music-toggle]');

async function open(page: Page, path: string, mode: MusicMode) {
  await mockMusic(page, mode);
  if (mode === 'none') {
    const manifest = page.waitForResponse('**/catalogs/music.manifest.json');
    await page.goto(path);
    await (await manifest).finished();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    // O `toBeHidden` passaria também no `pending` (lugar reservado, invisível, #581): a medida só
    // vale depois de o player decidir esconder.
    await expect(player(page)).toHaveAttribute('data-state', 'hidden');
  } else {
    await page.goto(path);
    await expectMusicState(page, mode);
  }
  await page.evaluate(() => document.fonts.ready);
}

const box = async (locator: Locator) => {
  const b = await locator.boundingBox();
  if (!b) {
    throw new Error('controle sem caixa');
  }
  return b;
};

const opacityOf = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => Number(getComputedStyle(el).opacity));

/** Nomes das animações CSS rodando nos elementos do seletor. */
const runningAnimations = (page: Page, selector: string) =>
  page.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)].flatMap((el) =>
        el.getAnimations().map((a) => (a instanceof CSSAnimation ? a.animationName : ''))
      ),
    selector
  );

/** Tab até o controle (no máximo 40 vezes): o `:focus-visible` só vem do teclado. */
async function tabTo(page: Page, locator: Locator) {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (await locator.evaluate((el) => el === document.activeElement)) {
      return;
    }
  }
  throw new Error('o controle não recebeu o foco pelo Tab');
}

test.describe('Canto superior direito em ícones (#539)', () => {
  test.describe('desktop', () => {
    test.use({ viewport: { width: 1440, height: 900 } });
    test.beforeEach(({ isMobile }) => {
      test.skip(isMobile, 'medido no desktop; o celular tem o próprio bloco');
    });

    test('voltar, casinha, idioma e música numa linha, nessa ordem, com o vão de 0,75rem', async ({
      page,
    }) => {
      await open(page, '/about', 'paused');
      const [b, h, l, m] = [
        await box(back(page)),
        await box(home(page)),
        await box(locale(page)),
        await box(toggle(page)),
      ];
      const centers = [b, h, l, m].map((r) => r.y + r.height / 2);
      for (const c of centers) {
        expect(Math.abs(c - centers[0]), 'mesma linha').toBeLessThanOrEqual(1.5);
      }
      // A casinha (#707) entre o voltar e o idioma: navegação junta, depois as preferências.
      expect(b.x + b.width).toBeLessThan(h.x);
      expect(h.x + h.width).toBeLessThan(l.x);
      expect(l.x + l.width).toBeLessThan(m.x);
      expect(h.x - (b.x + b.width)).toBeCloseTo(12, 0);
      expect(l.x - (h.x + h.width)).toBeCloseTo(12, 0);
      expect(m.x - (l.x + l.width)).toBeCloseTo(12, 0);
      // A música fecha o canto, no `$gutter` (2vw = 28,8 px em 1440).
      expect(1440 - (m.x + m.width)).toBeCloseTo(28.8, 0);
      // Desenhos pixel nos tamanhos da issue.
      const globe = await box(page.locator('.locale-switch__globe'));
      expect([globe.width, globe.height]).toEqual([26, 26]);
      const house = await box(page.locator('.home-button__icon'));
      expect([house.width, house.height]).toEqual([26, 26]);
      await expect(page.locator('.home-button__icon')).toHaveAttribute(
        'shape-rendering',
        'crispEdges'
      );
      const speaker = await box(page.locator('.music-player__icon'));
      expect([speaker.width, speaker.height]).toEqual([32, 26]);
      await expect(page.locator('.return-button__arrow')).toHaveAttribute(
        'shape-rendering',
        'crispEdges'
      );
    });

    test('sem música, o idioma ocupa o canto (sem buraco)', async ({ page }) => {
      await open(page, '/about', 'none');
      const l = await box(locale(page));
      expect(1440 - (l.x + l.width)).toBeCloseTo(28.8, 0);
      // O player escondido mora na fileira e não ocupa lugar nela (no protótipo ele tinha um
      // contêiner fixo próprio e sobrava um buraco).
      await expect(page.locator('.global-return [data-music-player]')).toHaveCount(1);
      await expect(player(page)).toHaveCSS('display', 'none');
    });

    for (const { homePath, inner, name, homeName } of [
      { homePath: '/', inner: '/about', name: 'Voltar', homeName: 'Página inicial' },
      { homePath: '/en', inner: '/en/about', name: 'Back', homeName: 'Home' },
    ]) {
      test(`${homePath}: voltar e casinha invisíveis saem do Tab e da árvore, sem mover o globo e a música`, async ({
        page,
      }) => {
        await open(page, inner, 'paused');
        const before = { globe: await box(locale(page)), music: await box(toggle(page)) };

        await page.goto(homePath);
        await expectMusicState(page, 'paused');
        await page.evaluate(() => document.fonts.ready);
        for (const [control, controlName] of [
          [back(page), name],
          [home(page), homeName],
        ] as const) {
          await expect(control).toHaveCSS('visibility', 'hidden');
          await expect(page.getByRole('link', { name: controlName, exact: true })).toHaveCount(0);
          await control.evaluate((el) => (el as HTMLElement).focus());
          expect(await control.evaluate((el) => el === document.activeElement)).toBe(false);
        }
        // Tab até o globo: o voltar e a casinha, logo antes dele, nunca recebem o foco.
        await tabTo(page, locale(page));
        expect(await back(page).evaluate((el) => el.matches(':focus'))).toBe(false);
        expect(await home(page).evaluate((el) => el.matches(':focus'))).toBe(false);

        // O voltar continua ocupando o lugar: globo e alto-falante no mesmo ponto da rota interna.
        const after = { globe: await box(locale(page)), music: await box(toggle(page)) };
        expect(after.globe.x).toBeCloseTo(before.globe.x, 0);
        expect(after.music.x).toBeCloseTo(before.music.x, 0);
      });
    }

    test('voltar: seta, 1ª letra pixel e a palavra do i18n, sem caixa alta', async ({ page }) => {
      await open(page, '/about', 'paused');
      await expect(back(page)).toHaveText('Voltar');
      await expect(back(page)).toHaveCSS('text-transform', 'none');
      await expect(page.locator('.return-button__pixel')).toHaveText('V');
      await expect(page.locator('.return-button__pixel')).toHaveCSS(
        'font-family',
        /PF Pixel Script/
      );
      const word = await box(page.locator('.return-button__word'));
      expect(word.width).toBeGreaterThan(20);
    });

    test('música pausada: ×, sem ondas e sem piscar', async ({ page }) => {
      await open(page, '/about', 'paused');
      expect(await opacityOf(page, '.music-player__mute')).toBe(1);
      expect(await opacityOf(page, '.music-player__wave--1')).toBe(0);
      expect(await opacityOf(page, '.music-player__wave--2')).toBe(0);
      expect(await runningAnimations(page, '.music-player__icon')).toEqual([]);
    });

    test('música aguardando o clique: ×, sem ondas, pisca de leve', async ({ page }) => {
      await open(page, '/about', 'waiting');
      expect(await opacityOf(page, '.music-player__mute')).toBe(1);
      expect(await opacityOf(page, '.music-player__wave--1')).toBe(0);
      expect(await opacityOf(page, '.music-player__wave--2')).toBe(0);
      expect(await runningAnimations(page, '.music-player__icon')).toEqual([
        expect.stringContaining('music-player-blink'),
      ]);
    });

    test('música tocando: a 1ª onda fica, a 2ª pisca, sem ×', async ({ page }) => {
      await open(page, '/about', 'playing');
      expect(await opacityOf(page, '.music-player__mute')).toBe(0);
      expect(await opacityOf(page, '.music-player__wave--1')).toBe(1);
      expect(await runningAnimations(page, '.music-player__wave--2')).toEqual([
        expect.stringContaining('music-player-wave'),
      ]);
      await expect(toggle(page)).toHaveAccessibleName('Música');
      await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    });

    test('hover e foco no idioma: o globo gira e a sigla vira a do destino', async ({ page }) => {
      await open(page, '/about', 'paused');
      const now = page.locator('.locale-switch__code-now');
      const next = page.locator('.locale-switch__code-next');
      await expect(now).toHaveText('pt');
      await expect(next).toHaveText('en');
      expect(await opacityOf(page, '.locale-switch__code-now')).toBe(1);
      expect(await opacityOf(page, '.locale-switch__code-next')).toBe(0);
      expect(await runningAnimations(page, '.locale-switch__frame')).toEqual([]);

      await locale(page).hover();
      await expect.poll(() => opacityOf(page, '.locale-switch__code-next')).toBe(1);
      await expect.poll(() => opacityOf(page, '.locale-switch__code-now')).toBe(0);
      expect(await runningAnimations(page, '.locale-switch__frame')).toHaveLength(4);

      await page.mouse.move(2, 500);
      await expect.poll(() => opacityOf(page, '.locale-switch__code-next')).toBe(0);

      await tabTo(page, locale(page));
      expect(await locale(page).evaluate((el) => el.matches(':focus-visible'))).toBe(true);
      await expect.poll(() => opacityOf(page, '.locale-switch__code-next')).toBe(1);
      expect(await runningAnimations(page, '.locale-switch__frame')).toHaveLength(4);
    });

    test('reduced motion: globo parado, sigla troca sem deslizar, ondas fixas', async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, '/about', 'playing');
      await locale(page).hover();
      // Sem transição: a troca é imediata.
      expect(await opacityOf(page, '.locale-switch__code-next')).toBe(1);
      expect(await runningAnimations(page, '.locale-switch__frame')).toEqual([]);
      const frames = await page
        .locator('.locale-switch__frame')
        .evaluateAll((els) => els.map((el) => Number(getComputedStyle(el).opacity)));
      expect(frames).toEqual([0, 0, 1, 0]);

      expect(await runningAnimations(page, '.music-player__wave--2')).toEqual([]);
      expect(await opacityOf(page, '.music-player__wave--1')).toBe(1);
      expect(await opacityOf(page, '.music-player__wave--2')).toBe(1);
    });

    for (const { path, name, backName, homeName, music } of [
      {
        path: '/about',
        name: /^pt ?, mudar para English$/,
        backName: 'Voltar',
        homeName: 'Página inicial',
        music: 'Música',
      },
      {
        path: '/en/about',
        name: /^en ?, switch to Português$/,
        backName: 'Back',
        homeName: 'Home',
        music: 'Music',
      },
    ]) {
      test(`${path}: nomes acessíveis e foco visível nos quatro`, async ({ page }) => {
        await open(page, path, 'paused');
        await expect(page.getByRole('link', { name: backName, exact: true })).toHaveId(
          'return-button'
        );
        await expect(page.getByRole('link', { name: homeName, exact: true })).toHaveId(
          'home-button'
        );
        const link = page
          .getByRole('navigation', { name: path === '/about' ? 'Idioma' : 'Language' })
          .getByRole('link', { name });
        await expect(link).toHaveCount(1);
        // Tooltip só nos portadores `aria-hidden` (#584): no link o `title` viraria descrição.
        await expect(link).not.toHaveAttribute('title');
        await expect(link).toHaveAccessibleDescription('');
        await expect(page.locator('.locale-switch__tip')).toHaveAttribute(
          'title',
          path === '/about' ? 'English' : 'Português'
        );
        await expect(link).toHaveAttribute('data-astro-reload', '');
        // A sigla atual abre o nome (#584); a do destino é só desenho.
        await expect(page.locator('.locale-switch__code')).not.toHaveAttribute('aria-hidden');
        await expect(page.locator('.locale-switch__code-next')).toHaveAttribute(
          'aria-hidden',
          'true'
        );
        // Nome fixo; o estado (pausado) só no `aria-pressed` (#559).
        await expect(toggle(page)).toHaveAccessibleName(music);
        await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');

        for (const control of [back(page), home(page), link, toggle(page)]) {
          await tabTo(page, control);
          await expect(control).toHaveCSS('outline-style', 'solid');
          await expect(control).toHaveCSS('outline-width', '2px');
          await expect(control).toHaveCSS('outline-offset', '2px');
          const color = await control.evaluate((el) => getComputedStyle(el).color);
          await expect(control).toHaveCSS('outline-color', color);
        }
      });
    }

    test('alvos de 24 px ou mais, sem sobreposição', async ({ page }) => {
      await open(page, '/about', 'paused');
      await expectTargets(page, 24);
    });

    test('nos Showcases no desktop, a fileira do canto segue transparente (#893)', async ({
      page,
    }) => {
      await open(page, '/showcase/a-leste', 'paused');
      const style = await page.locator('.global-return').evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          backgroundColor: cs.backgroundColor,
          backdropFilter: cs.backdropFilter,
        };
      });
      expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(style.backdropFilter).toBe('none');
    });
  });

  test.describe('Contraste dos controles do canto nos Showcases no celular (#893)', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

    for (const path of ['/showcase/a-leste', '/en/showcase/a-leste']) {
      test(`${path}: retângulo reto translúcido com blur e controles fora da área da flor`, async ({
        page,
      }) => {
        await open(page, path, 'paused');
        const style = await page.locator('.global-return').evaluate((el) => {
          const cs = getComputedStyle(el);
          return {
            backgroundColor: cs.backgroundColor,
            borderRadius: cs.borderRadius,
            backdropFilter: cs.backdropFilter,
          };
        });
        expect(style.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
        expect(style.borderRadius).toBe('0px');
        expect(style.backdropFilter).toContain('blur(8px)');
        await expectTargets(page, 44);
      });
    }

    test('fora de Showcase (/about), a fileira do canto segue transparente no celular', async ({
      page,
    }) => {
      await open(page, '/about', 'paused');
      const style = await page.locator('.global-return').evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          backgroundColor: cs.backgroundColor,
          backdropFilter: cs.backdropFilter,
        };
      });
      expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(style.backdropFilter).toBe('none');
    });
  });

  for (const width of [320, 360, 375, 390, 1440]) {
    test(`${width} px: nenhum controle na área da flor, sem rolagem lateral`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, 'a largura é a do teste');
      await page.setViewportSize({ width, height: 700 });
      await open(page, '/about', 'paused');
      const reserve = await flowerReserveEnd(page);
      for (const control of [back(page), home(page), locale(page), toggle(page)]) {
        expect((await box(control)).x).toBeGreaterThanOrEqual(reserve);
      }
      // Abaixo do corte compacto (#707) o vão da fileira é de 6 px; acima, de 12 px.
      const gap = (await box(locale(page))).x - (await box(home(page))).x - 26;
      expect(gap).toBeCloseTo(width <= CORNER_ROW_COMPACT_MAX ? 6 : 12, 0);
      await expectTargets(page, 24);
      const word = await box(page.locator('.return-button__word'));
      if (width <= CORNER_ROW_FULL_MIN) {
        // Só a seta: a palavra fica para o leitor de tela, e o nome não muda.
        expect(word.width).toBeLessThanOrEqual(1);
        await expect(back(page)).toHaveAttribute('aria-label', 'Voltar');
        await expect(page.locator('.return-button__arrow')).toBeVisible();
      } else {
        expect(word.width).toBeGreaterThan(20);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBe(true);
    });
  }

  test('no corte medido, a fileira inteira ainda começa fora da área da flor', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a largura é a do teste');
    // Um px acima do `$corner-row-full-min`: a palavra aparece e a fileira cabe.
    await page.setViewportSize({ width: CORNER_ROW_FULL_MIN + 1, height: 700 });
    await open(page, '/about', 'paused');
    expect((await box(page.locator('.return-button__word'))).width).toBeGreaterThan(20);
    expect((await box(back(page))).x).toBeGreaterThanOrEqual(await flowerReserveEnd(page));
  });
});

/**
 * Toque acima do corte compacto (#539): alvos de 44 px. 375 px (`$corner-row-compact-max` + 1, o
 * iPhone) é a 1ª largura com eles; 389 px (`$corner-row-full-min`), a última só com a seta do
 * voltar; 390 px, a 1ª com a palavra; 393 px, outro celular comum (Pixel e iPhone Pro). O `Set` tira
 * as repetidas se um corte mudar e cair numa das larguras fixas (o Playwright recusa título igual).
 */
for (const width of new Set([
  CORNER_ROW_COMPACT_MAX + 1,
  CORNER_ROW_FULL_MIN,
  CORNER_ROW_FULL_MIN + 1,
  390,
  393,
])) {
  test.describe(`Canto no toque, ${width} px (#539)`, () => {
    test.use({ viewport: { width, height: 700 }, hasTouch: true, isMobile: true });
    test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

    test('alvos de 44 px no toque, sem sobreposição e fora da área da flor', async ({ page }) => {
      await open(page, '/about', 'paused');
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      await expectTargets(page, 44);
    });

    test('com a fonte de fallback, os alvos continuam fora da flor', async ({ page }) => {
      await page.route('**/fonts/*.woff2', (route) => route.abort());
      await open(page, '/about', 'paused');
      await expectTargets(page, 44);
    });
  });
}

/**
 * Toque até o corte compacto (#707, decisão do dono registrada na issue): com a casinha, quatro
 * alvos de 44 px (176 px) não cabem nos 136 px entre a área da flor e o `$gutter` de 320 px. Até
 * `$corner-row-compact-max` a fileira fica numa linha, com vão de 6 px, e os alvos de toque caem
 * para o mínimo AA de 24 px (WCAG 2.5.8; os controles mais largos têm a própria caixa, até 34 px).
 * A regra dos 44 px da #539 vale só acima do corte (bloco acima).
 */
test.describe('Canto no toque, 320 px (#539, #707)', () => {
  test.use({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

  test('alvos de 24 px no toque, sem sobreposição e fora da área da flor', async ({ page }) => {
    await open(page, '/about', 'paused');
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    await expectTargets(page, 24);
  });

  test('com a fonte de fallback (antes da web font), o alvo do voltar continua fora da flor', async ({
    page,
  }) => {
    // O alvo do voltar só com a seta é o mais perto da área da flor (2,2 px em 320 px, #707). Antes
    // da #689 a sigla na fonte de fallback empurrava a fileira, e a folga dependia da máquina.
    await page.route('**/fonts/*.woff2', (route) => route.abort());
    await open(page, '/about', 'paused');
    await expectTargets(page, 24);
  });

  test('com uma fonte de fallback larga, a sigla não move o globo nem o voltar', async ({
    page,
  }) => {
    await open(page, '/about', 'paused');
    const before = { back: (await box(back(page))).x, globe: (await box(locale(page))).x };
    const code = page.locator('.locale-switch__code');
    // Com a fonte do site a sigla ocupa a largura reservada: sem sobra e sem passar dela.
    const textWidth = () =>
      page.locator('.locale-switch__code-next').evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().width;
      });
    expect(Math.abs((await textWidth()) - (await box(code)).width)).toBeLessThanOrEqual(0.5);

    // Letras mais largas que as de qualquer fallback (a DejaVu Sans dá 14,9 px), sem depender das
    // fontes da máquina.
    await page.addStyleTag({
      content: '.locale-switch__code > * { letter-spacing: 0.25em !important; }',
    });
    expect(await textWidth()).toBeGreaterThan(17);
    expect((await box(back(page))).x).toBeCloseTo(before.back, 1);
    expect((await box(locale(page))).x).toBeCloseTo(before.globe, 1);
    await expectTargets(page, 24);
  });
});

/**
 * Varre a linha do centro de cada controle com `elementFromPoint` (alvo de verdade, com o
 * pseudo-elemento) e mede quanto dela é do próprio controle, na horizontal e na vertical. Um alvo
 * coberto pelo vizinho perde pontos, então a medida também prova que eles não se sobrepõem.
 *
 * O Chromium acerta o alvo transformado até 1 px antes da borda esquerda (medido: 0,98 px, com passo
 * de 1/64 px), e o passo daqui é de 0,5 px: o `left` sai de 0,5 a 1 px menor que o da caixa. O erro é
 * para o lado mais rigoroso (#689: 167,63 medido, 168,31 na caixa) e cabe na folga da fileira.
 */
async function expectTargets(page: Page, min: number) {
  const controls = {
    voltar: '#return-button',
    casinha: '#home-button',
    idioma: '[data-locale-switch] a[data-locale-option]',
    música: '[data-music-toggle]',
  };
  const reserve = await flowerReserveEnd(page);
  for (const [name, selector] of Object.entries(controls)) {
    const runs = await page.evaluate((sel) => {
      const el = document.querySelector(sel);
      if (!el) {
        return null;
      }
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const owns = (x: number, y: number) => {
        const hit = document.elementFromPoint(x, y);
        return hit !== null && el.contains(hit);
      };
      // Anda 0,5 px por vez a partir do centro enquanto o ponto ainda é do controle.
      const walk = (dx: number, dy: number) => {
        let steps = 0;
        while (steps < 400 && owns(cx + dx * (steps + 1), cy + dy * (steps + 1))) {
          steps += 1;
        }
        return steps * 0.5;
      };
      const left = cx - walk(-0.5, 0);
      const right = cx + walk(0.5, 0);
      const top = cy - walk(0, -0.5);
      const bottom = cy + walk(0, 0.5);
      return { left, width: right - left, height: bottom - top };
    }, selector);
    expect(runs, name).not.toBeNull();
    expect(runs?.width ?? 0, `${name}: largura do alvo`).toBeGreaterThanOrEqual(min - 1);
    expect(runs?.height ?? 0, `${name}: altura do alvo`).toBeGreaterThanOrEqual(min - 1);
    expect(runs?.left ?? 0, `${name}: alvo fora da flor`).toBeGreaterThanOrEqual(reserve);
  }
}
