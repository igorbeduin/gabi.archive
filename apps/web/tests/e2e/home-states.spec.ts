import type { Page } from '@playwright/test';
import { HOME_OPENING_BAND } from '../../src/components/pages-content/Home/components/HomeSection/home-state';
import { openHomeMenu, settleHome, settleHomeState } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Home em dois estados (#705, decisões do dono de 08/12/2026): a abertura, só com a colagem
 * centrada a 92% da tela no eixo que limitar, e o estado "menu", o layout de sempre, com a dica e o
 * menu. Gestos de rolar trocam o estado, um por transição, sem rolagem real da página.
 */

/** Fração da tela que a colagem ocupa na abertura (`HOME_OPENING_FILL`). */
const FILL = 0.92;
const DESKTOP_VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
] as const;

const SHELL = '[data-home-sections]';
const NAV_LINK = '[data-home-section="nav"] a[href]';

type Geometry = {
  state: string | null;
  stage: { left: number; top: number; width: number; height: number };
  /** Altura da seção `stage` em px de desenho (sem as escalas). */
  stageDesignHeight: number;
  /** A caixa da colagem no layout de sempre: a escala `fitHome` em torno do centro do shell. */
  menuStage: { left: number; top: number; width: number; height: number };
  viewport: { w: number; h: number };
  scrollHeight: number;
  hidden: { opacity: string; inert: boolean }[];
};

async function geometry(page: Page): Promise<Geometry> {
  return page.evaluate((selector) => {
    const shell = document.querySelector<HTMLElement>(selector);
    const stage = shell?.querySelector<HTMLElement>('[data-home-section="stage"]');
    if (!shell || !stage) {
      throw new Error('sem a Home');
    }
    const r = stage.getBoundingClientRect();
    const s = shell.getBoundingClientRect();
    const f = Number(shell.dataset.homeScale);
    const y = Number.parseFloat(stage.style.getPropertyValue('--home-section-y')) || 0;
    const cx = s.left + s.width / 2;
    const cy = s.top + s.height / 2;
    return {
      state: shell.getAttribute('data-home-state'),
      stage: { left: r.left, top: r.top, width: r.width, height: r.height },
      stageDesignHeight: stage.offsetHeight,
      menuStage: {
        left: cx + f * (stage.offsetLeft - shell.clientWidth / 2),
        top: cy + f * (stage.offsetTop + y - shell.clientHeight / 2),
        width: f * stage.offsetWidth,
        height: f * stage.offsetHeight,
      },
      viewport: { w: window.innerWidth, h: window.innerHeight },
      scrollHeight: document.scrollingElement?.scrollHeight ?? -1,
      hidden: [
        ...shell.querySelectorAll<HTMLElement>(
          '[data-home-section="hint"], [data-home-section="nav"]'
        ),
      ].map((el) => ({ opacity: getComputedStyle(el).opacity, inert: el.inert })),
    };
  }, SHELL);
}

/**
 * Abertura: a colagem a 92% da tela no eixo que limita, centrada na horizontal e com a faixa das
 * peças centrada na vertical (#844); dica e menu escondidos e inert.
 */
function expectOpening(g: Geometry) {
  expect(g.state).toBe('opening');
  const fx = g.stage.width / g.viewport.w;
  const fy = g.stage.height / g.viewport.h;
  expect(Math.max(fx, fy), JSON.stringify(g)).toBeCloseTo(FILL, 2);
  expect(Math.min(fx, fy)).toBeLessThanOrEqual(FILL + 0.005);
  expect(Math.abs(g.stage.left + g.stage.width / 2 - g.viewport.w / 2)).toBeLessThanOrEqual(2);
  // Na vertical: no retrato mobile (#894) o palco retrato já enquadra as peças e centra no meio;
  // no desktop e em landscape vale a faixa das peças no quadro de 1920 × 866 (#844).
  const isPortraitMobile = g.viewport.w <= 768 && g.viewport.h > g.viewport.w;
  if (isPortraitMobile) {
    expect(Math.abs(g.stage.top + g.stage.height / 2 - g.viewport.h / 2)).toBeLessThanOrEqual(2);
  } else {
    const perPx = g.stage.height / g.stageDesignHeight;
    const band = (HOME_OPENING_BAND.top + HOME_OPENING_BAND.bottom) / 2;
    expect(Math.abs(g.stage.top + band * perPx - g.viewport.h / 2)).toBeLessThanOrEqual(2);
  }
  expect(g.hidden).toEqual([
    { opacity: '0', inert: true },
    { opacity: '0', inert: true },
  ]);
  expect(g.scrollHeight).toBe(g.viewport.h);
}

/** Menu: o layout de sempre (escala `fitHome`, sem nada por cima), dica e menu à vista. */
function expectMenu(g: Geometry) {
  expect(g.state).toBe('menu');
  for (const key of ['left', 'top', 'width', 'height'] as const) {
    expect(Math.abs(g.stage[key] - g.menuStage[key]), `${key}: ${JSON.stringify(g)}`).toBeLessThan(
      1
    );
  }
  expect(g.hidden).toEqual([
    { opacity: '1', inert: false },
    { opacity: '1', inert: false },
  ]);
  expect(g.scrollHeight).toBe(g.viewport.h);
}

/** O primeiro link do menu recebe o clique no centro dele (nada por cima, nada inert). */
async function navLinkHit(page: Page): Promise<boolean> {
  return page
    .locator(NAV_LINK)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return target !== null && el.contains(target);
    });
}

/** Peças da colagem: um toque que começa nelas é arrasto, não swipe (home-state.ts). */
const PIECES = '[data-collage-editor-item], .collage-editable--interactive';

/**
 * Swipe vertical de toque (CDP): `dy` > 0 leva o dedo para cima, como rolar para baixo. Sem `from`,
 * começa na borda esquerda, a meia altura, fora da colagem (conferido: nenhuma peça no ponto).
 */
async function swipe(page: Page, dy: number, from?: { x: number; y: number }) {
  const vp = page.viewportSize() ?? { width: 393, height: 727 };
  const x = from?.x ?? 4;
  const y0 = from?.y ?? vp.height / 2 + dy / 2;
  if (!from) {
    const onPiece = await page.evaluate(
      ([px, py, sel]) => document.elementFromPoint(px, py)?.closest(sel) != null,
      [x, y0, PIECES] as const
    );
    expect(onPiece, 'o swipe começa fora das peças').toBe(false);
  }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y: y0 }],
  });
  for (let step = 1; step <= 6; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: y0 - (dy * step) / 6 }],
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/**
 * Espera as trocas de 0,01 ms da regra global de movimento reduzido (global.scss) assentarem: a
 * troca de estado em si não tem transição (conferido antes), mas o navegador só aplica o fim dessas
 * trocas num quadro seguinte.
 */
async function nextFrames(page: Page) {
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-home-sections]')
        ?.getAnimations({ subtree: false })
        .every((a) => a.playState === 'finished') ?? false,
    undefined
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
}

/** `scrollTop` da raiz, do `body` e do `main#main-content`. */
async function scrollTops(page: Page): Promise<number[]> {
  return page.evaluate(() => [
    document.scrollingElement?.scrollTop ?? -1,
    document.body.scrollTop,
    document.getElementById('main-content')?.scrollTop ?? -1,
  ]);
}

async function gotoHome(page: Page, viewport?: { width: number; height: number }) {
  if (viewport) {
    await page.setViewportSize(viewport);
  }
  await page.goto('/');
  await settleHome(page);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gabi-debug', '0');
  });
});

test.describe('Abertura da Home (#705)', () => {
  for (const viewport of DESKTOP_VIEWPORTS) {
    test(`em ${viewport.width}×${viewport.height}: só a colagem, a 92% e centrada`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, 'tamanhos de computador');
      await gotoHome(page, viewport);
      expectOpening(await geometry(page));
      expect(await navLinkHit(page)).toBe(false);
      // Sem foco: o link do menu escondido não o recebe.
      const focused = await page
        .locator(NAV_LINK)
        .first()
        .evaluate((el: HTMLElement) => {
          el.focus();
          return document.activeElement === el;
        });
      expect(focused).toBe(false);
    });
  }

  test('no celular: só a colagem, a 92% e centrada', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'tamanho de celular');
    await gotoHome(page);
    expectOpening(await geometry(page));
    expect(await navLinkHit(page)).toBe(false);
  });

  test('primeira pintura: sem os módulos JS a Home já chega na abertura', async ({ page }) => {
    // Só o script inline do shell roda (o mesmo que roda antes da primeira pintura): o menu não
    // pisca antes do JS.
    await page.route(/\/_astro\/.*\.js(\?.*)?$/, (route) => route.abort());
    await page.goto('/');
    await expect(page.locator('[data-home-section-bound]')).toHaveCount(0);
    expectOpening(await geometry(page));
    // A reserva do script inline: sem o módulo, uma tecla ainda revela o menu.
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
    await expect(page.locator(NAV_LINK).first()).not.toHaveJSProperty('inert', true);
    const inert = await page
      .locator(SHELL)
      .evaluate((shell) =>
        [...shell.querySelectorAll<HTMLElement>(':scope > [data-home-section]')].map(
          (el) => el.inert
        )
      );
    expect(inert).toEqual([false, false, false]);
  });

  test('com o debug salvo, a Home já nasce no menu', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    // Sem os módulos: o estado vem só do script inline.
    await page.route(/\/_astro\/.*\.js(\?.*)?$/, (route) => route.abort());
    await page.goto('/');
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
  });
});

test.describe('Gestos que levam ao menu (#705)', () => {
  const keys = ['ArrowDown', 'PageDown', 'Space'] as const;
  for (const key of keys) {
    test(`tecla ${key}`, async ({ page }) => {
      await gotoHome(page);
      await page.keyboard.press(key);
      await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
      await settleHomeState(page);
      expectMenu(await geometry(page));
      expect(await navLinkHit(page)).toBe(true);
    });
  }

  for (const viewport of DESKTOP_VIEWPORTS) {
    test(`roda do mouse em ${viewport.width}×${viewport.height}`, async ({ page, isMobile }) => {
      test.skip(isMobile, 'roda só no computador');
      await gotoHome(page, viewport);
      await page.mouse.move(viewport.width / 2, viewport.height / 2);
      await page.mouse.wheel(0, 120);
      await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
      await settleHomeState(page);
      expectMenu(await geometry(page));
      expect(await navLinkHit(page)).toBe(true);
    });
  }

  test('roda com |deltaY| até 4 não conta', async ({ page, isMobile }) => {
    test.skip(isMobile, 'roda só no computador');
    await gotoHome(page);
    await page.evaluate(() => {
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: 4, bubbles: true }));
    });
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
  });

  test('arrastar o retrato 120 px não troca o estado', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'toque só no celular');
    await gotoHome(page);
    const portrait = page.locator('[data-collage-editor-item="main"]');
    await expect(portrait).toHaveAttribute('data-collage-editor-bound', 'true');
    const box = await portrait.boundingBox();
    if (!box) {
      throw new Error('sem o retrato');
    }
    await swipe(page, 120, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await settleHomeState(page);
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
  });

  test('swipe de toque para cima', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'toque só no celular');
    await gotoHome(page);
    // 30 px não contam; mais de 40 px, sim.
    await swipe(page, 30);
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
    await swipe(page, 120);
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
    await settleHomeState(page);
    expectMenu(await geometry(page));
    expect(await navLinkHit(page)).toBe(true);
  });

  test('Tab: vai ao menu e o foco cai no primeiro item, visível', async ({ page }) => {
    await gotoHome(page);
    await page.keyboard.press('Tab');
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
    await expect(page.locator(NAV_LINK).first()).toBeFocused();
    // O foco não rola nada (página travada): nem a raiz, nem o body, nem o main.
    expect(await scrollTops(page)).toEqual([0, 0, 0]);
    await settleHomeState(page);
    expectMenu(await geometry(page));
    const link = page.locator(NAV_LINK).first();
    await expect(link).toBeInViewport();
    expect(await navLinkHit(page)).toBe(true);
    // O Tab seguinte segue pelo menu.
    await page.keyboard.press('Tab');
    await expect(page.locator(NAV_LINK).nth(1)).toBeFocused();
  });

  test('Shift+Tab: vai ao menu e o foco cai no último item, sem rolar', async ({ page }) => {
    await gotoHome(page);
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
    await expect(page.locator(NAV_LINK).last()).toBeFocused();
    expect(await scrollTops(page)).toEqual([0, 0, 0]);
  });

  test('Tab num campo de texto não troca o estado', async ({ page }) => {
    await gotoHome(page);
    await page.evaluate(() => {
      const field = document.createElement('input');
      field.id = 'probe-field';
      document.body.append(field);
      field.focus();
    });
    await page.evaluate(() => {
      const field = document.getElementById('probe-field');
      field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    });
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
  });

  test('leitor de tela: o botão oculto da abertura leva ao menu', async ({ page }) => {
    await gotoHome(page);
    const button = page.getByRole('button', { name: 'Ver o menu', exact: true });
    await expect(button).toHaveCount(1);
    // Fora do trecho inert: o leitor de tela o alcança na abertura.
    expect(await button.evaluate((el) => el.closest('[inert]') === null)).toBe(true);
    await button.focus();
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
    await expect(page.locator(NAV_LINK).first()).toBeFocused();
    await settleHomeState(page);
    expectMenu(await geometry(page));
    expect(await scrollTops(page)).toEqual([0, 0, 0]);
  });

  test('a troca anima 700 ms com cubic-bezier(.2,.7,.2,1); dica e menu entram depois de 35%', async ({
    page,
  }) => {
    await gotoHome(page);
    const timing = await page.evaluate((selector) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
      const shell = document.querySelector<HTMLElement>(selector);
      const nav = shell?.querySelector<HTMLElement>('[data-home-section="nav"]');
      const of = (el: Element | null | undefined) =>
        (el?.getAnimations() ?? [])
          .filter((a): a is CSSTransition => a instanceof CSSTransition)
          .map((a) => {
            const t = a.effect?.getTiming();
            return {
              property: a.transitionProperty,
              duration: t?.duration,
              delay: t?.delay,
              easing: t?.easing,
            };
          })
          .sort((a, b) => a.property.localeCompare(b.property));
      return { shell: of(shell), nav: of(nav) };
    }, SHELL);
    const ease = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
    expect(timing.shell).toEqual([
      { property: 'scale', duration: 700, delay: 0, easing: ease },
      { property: 'translate', duration: 700, delay: 0, easing: ease },
    ]);
    expect(timing.nav).toEqual([
      { property: 'opacity', duration: 490, delay: 245, easing: 'ease' },
      { property: 'translate', duration: 700, delay: 245, easing: ease },
    ]);
  });
});

test.describe('Volta à abertura (#705)', () => {
  for (const key of ['ArrowUp', 'PageUp'] as const) {
    test(`tecla ${key}`, async ({ page }) => {
      await gotoHome(page);
      await openHomeMenu(page);
      await page.keyboard.press(key);
      await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
      await settleHomeState(page);
      expectOpening(await geometry(page));
    });
  }

  test('com o foco no menu, ↑ leva o foco ao botão oculto, não ao body', async ({ page }) => {
    await gotoHome(page);
    await page.keyboard.press('Tab');
    await expect(page.locator(NAV_LINK).first()).toBeFocused();
    await settleHomeState(page);
    await page.keyboard.press('ArrowUp');
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
    await expect(page.getByRole('button', { name: 'Ver o menu', exact: true })).toBeFocused();
    expect(await scrollTops(page)).toEqual([0, 0, 0]);
  });

  test('roda para cima', async ({ page, isMobile }) => {
    test.skip(isMobile, 'roda só no computador');
    await gotoHome(page);
    await openHomeMenu(page);
    await page.mouse.move(400, 300);
    await page.mouse.wheel(0, -120);
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
    await settleHomeState(page);
    expectOpening(await geometry(page));
  });

  test('swipe de toque para baixo', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'toque só no celular');
    await gotoHome(page);
    await openHomeMenu(page);
    await swipe(page, -120);
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
    await settleHomeState(page);
    expectOpening(await geometry(page));
  });
});

test.describe('Volta à Home por View Transition (#705)', () => {
  test('a casinha do /about traz a Home na abertura já no astro:after-swap', async ({ page }) => {
    await page.goto('/about');
    await page.evaluate(() => {
      const w = window as unknown as { __homeSwap?: unknown };
      document.addEventListener(
        'astro:after-swap',
        () => {
          const shell = document.querySelector<HTMLElement>('[data-home-sections]');
          w.__homeSwap = shell && {
            state: shell.dataset.homeState ?? null,
            inert: [
              ...shell.querySelectorAll<HTMLElement>(
                ':scope > [data-home-section="hint"], :scope > [data-home-section="nav"]'
              ),
            ].map((el) => el.inert),
            scale: shell.style.getPropertyValue('--home-opening-scale'),
            x: shell.style.getPropertyValue('--home-opening-x'),
            y: shell.style.getPropertyValue('--home-opening-y'),
          };
        },
        { once: true }
      );
    });
    await page.locator('#home-button').click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/');
    const swap = await page.waitForFunction(
      () => (window as unknown as { __homeSwap?: unknown }).__homeSwap
    );
    const snapshot = (await swap.jsonValue()) as {
      state: string | null;
      inert: boolean[];
      scale: string;
      x: string;
      y: string;
    };
    expect(snapshot.state).toBe('opening');
    expect(snapshot.inert).toEqual([true, true]);
    expect(Number(snapshot.scale)).toBeGreaterThan(0);
    expect(snapshot.x).toMatch(/^-?[\d.]+px$/);
    expect(snapshot.y).toMatch(/^-?[\d.]+px$/);
    await settleHome(page);
    expectOpening(await geometry(page));
  });
});

test.describe('Um gesto por transição (#705)', () => {
  test('gestos durante a animação são ignorados; depois dela, valem', async ({ page }) => {
    await gotoHome(page);
    const during = await page.evaluate((selector) => {
      const key = (k: string) =>
        window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      key('PageDown');
      key('ArrowUp');
      window.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true }));
      return document.querySelector(selector)?.getAttribute('data-home-state');
    }, SHELL);
    expect(during).toBe('menu');
    await settleHomeState(page);
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'menu');
    await page.keyboard.press('ArrowUp');
    await expect(page.locator(SHELL)).toHaveAttribute('data-home-state', 'opening');
  });
});

test.describe('Movimento reduzido (#705)', () => {
  test('a troca é instantânea, sem animação', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await gotoHome(page);
    expectOpening(await geometry(page));
    const animations = await page.evaluate((selector) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }));
      const shell = document.querySelector<HTMLElement>(selector);
      const sections = shell?.querySelectorAll(':scope > [data-home-section]') ?? [];
      return (
        [shell, ...sections]
          .flatMap((el) => el?.getAnimations() ?? [])
          // A regra global de movimento reduzido (global.scss) deixa toda troca com 0,01 ms: conta
          // só o que dura de verdade.
          .filter((a): a is CSSTransition => a instanceof CSSTransition)
          .filter(
            (a) =>
              Number(a.effect?.getTiming().duration ?? 0) +
                Number(a.effect?.getTiming().delay ?? 0) >
              1
          )
          .map((a) => a.transitionProperty)
      );
    }, SHELL);
    expect(animations).toEqual([]);
    await nextFrames(page);
    expectMenu(await geometry(page));
    // Sem trava: a volta vale na hora.
    await page.keyboard.press('ArrowUp');
    await nextFrames(page);
    expectOpening(await geometry(page));
  });
});

test.describe('Efeitos de roda continuam (#705)', () => {
  test('o tilt e o chaveiro respondem à roda na abertura e no menu', async ({ page, isMobile }) => {
    test.skip(isMobile, 'roda só no computador');
    await gotoHome(page);
    const tilt = page.locator('.collage__text--artista [data-tilt-on-scroll]');
    await expect(tilt).toHaveAttribute('data-tilt-bound', 'true');
    for (const deltaY of [120, -120]) {
      await expect(tilt).toHaveAttribute('data-scroll-tilt', 'idle');
      const keychainBefore = await page
        .locator('[data-home-chaveiro]')
        .evaluate((el) => getComputedStyle(el).transform);
      await page.evaluate((dy) => {
        const w = window as unknown as { __wheelTimer?: number };
        const fire = () =>
          window.dispatchEvent(new WheelEvent('wheel', { deltaY: dy, bubbles: true }));
        fire();
        w.__wheelTimer = window.setInterval(fire, 30);
      }, deltaY);
      try {
        await expect(tilt).not.toHaveAttribute('data-scroll-tilt', 'idle');
        await expect
          .poll(() =>
            page.locator('[data-home-chaveiro]').evaluate((el) => getComputedStyle(el).transform)
          )
          .not.toBe(keychainBefore);
      } finally {
        await page.evaluate(() => {
          window.clearInterval((window as unknown as { __wheelTimer?: number }).__wheelTimer);
        });
      }
      await expect(page.locator(SHELL)).toHaveAttribute(
        'data-home-state',
        deltaY > 0 ? 'menu' : 'opening'
      );
      await settleHomeState(page);
    }
  });
});
