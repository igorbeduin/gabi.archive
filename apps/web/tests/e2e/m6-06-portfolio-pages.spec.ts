import { hoverUntilMediaLoaded } from './fixtures/directory';
import { expect, type Page, test } from './fixtures/test';

/** 16×16 JPEG so hover decode is deterministic in CI (no R2). */
const HOVER_JPEG_FIXTURE = Buffer.from(
  '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJ/AB//Z',
  'base64'
);

async function mockHoverImages(page: Page) {
  await page.route('**/hover/*.jpg*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/jpeg',
      body: HOVER_JPEG_FIXTURE,
      headers: {
        'Access-Control-Allow-Origin': '*',
      },
    });
  });
}

/** Acima de `$bp-desktop` (1024 px) as listas usam a grade do Figma (#719). */
const isDesktop = (page: Page) => (page.viewportSize()?.width ?? 0) > 1024;

/**
 * Desde a #721, as duas listas são a mesma grade em qualquer largura (título, sobra, ano), e cada
 * título se alinha na coluna dos títulos: pela direita no Branding, pela esquerda no Trabalhos.
 */
test.describe('Directory alignment (M6-06)', () => {
  test('Branding: coluna alinhada pela direita', async ({ page }) => {
    await page.goto('/branding');

    const section = page.locator('.directory--right');
    await expect(section).toBeVisible();
    await expect(section).toHaveCSS('display', 'grid');
    for (const label of await section.locator('.project-card__label').all()) {
      await expect(label).toHaveCSS('justify-self', 'end');
    }
  });

  test('Trabalhos: coluna alinhada pela esquerda', async ({ page }) => {
    await page.goto('/trabalhos');

    const section = page.locator('.directory--left');
    await expect(section).toBeVisible();
    await expect(section).toHaveCSS('display', 'grid');
    for (const label of await section.locator('.project-card__label').all()) {
      await expect(label).toHaveCSS('justify-self', 'start');
    }
  });
});

test.describe('Directory numbering (M6-06)', () => {
  test('Branding should use suffix numbers in mockup order', async ({ page }) => {
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await expect(cards).toHaveCount(3);

    await expect(cards.nth(0).locator('.visually-hidden').first()).toHaveText('Langart');
    await expect(cards.nth(0).locator('.project-card__number')).toHaveText('.01');

    await expect(cards.nth(1).locator('.visually-hidden').first()).toHaveText('Leticila Piercer');
    await expect(cards.nth(1).locator('.project-card__number')).toHaveText('.02');

    await expect(cards.nth(2).locator('.visually-hidden').first()).toHaveText('Catarine Camargo');
    await expect(cards.nth(2).locator('.project-card__number')).toHaveText('.03');
  });

  test('Trabalhos should use prefix numbers', async ({ page }) => {
    await page.goto('/trabalhos');

    const cards = page.locator('.video-hover-trigger');
    await expect(cards.nth(0).locator('.project-card__number')).toHaveText('01.');
    await expect(cards.nth(0).locator('.visually-hidden').first()).toHaveText('Fylhas do Dragão');
    await expect(cards.nth(1).locator('.project-card__number')).toHaveText('02.');
    await expect(cards.nth(2).locator('.project-card__number')).toHaveText('03.');
  });
});

test.describe('Directory edge alignment (M6-06)', () => {
  test('Branding lines should share the same right edge', async ({ page }) => {
    await page.goto('/branding');

    const rights = await page
      .locator('.directory--right .video-hover-trigger')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().right)));

    expect(Math.abs(rights[0] - rights[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(rights[1] - rights[2])).toBeLessThanOrEqual(1);
  });

  test('Trabalhos lines should share the same left edge', async ({ page }) => {
    await page.goto('/trabalhos');

    const lefts = await page
      .locator('.directory--left .video-hover-trigger')
      .evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));

    expect(Math.abs(lefts[0] - lefts[1])).toBeLessThanOrEqual(1);
    expect(Math.abs(lefts[1] - lefts[2])).toBeLessThanOrEqual(1);
  });
});

type LeaveFrame = {
  t: number;
  bgOpacity: number;
  minTitleOpacity: number;
  hiddenTitles: number;
  hasBg: boolean;
};

/** A transição de opacidade de um título irmão, lida no próprio mouseleave. */
type SiblingTransition = { found: boolean; delay: number | null; endOpacity: string | null };

type LeaveRecord = {
  atLeave: {
    dimClass: boolean;
    hiddenTitles: number;
    siblingTransitions: SiblingTransition[];
  } | null;
  frames: LeaveFrame[];
  done: boolean;
};

/**
 * Grava, a cada quadro depois do `mouseleave` do título `index`, a opacidade do fundo, a
 * menor opacidade entre os títulos, quantos estão com `visibility: hidden` e se a lista
 * tem `has-bg` (halo). O listener entra depois do do componente, então `atLeave` é o
 * estado no mesmo quadro do `mouseleave`. Ali também fica a transição de opacidade de cada
 * irmão: `getAnimations()` recalcula o estilo e cria a `CSSTransition` na mesma tarefa, o que
 * prova, sem relógio, que a volta começa no mouseleave, sem atraso e indo para 1.
 */
async function recordAfterLeave(page: Page, index: number) {
  await page.evaluate((cardIndex) => {
    const cards = [...document.querySelectorAll<HTMLElement>('.video-hover-trigger')];
    // O que esmaece é o conteúdo do link (título e ano), não o link: a linha fina entre os cases
    // é o `::before` dele e não esmaece (#721).
    const dimmed = (el: HTMLElement) => el.querySelector<HTMLElement>('.project-card__label') ?? el;
    const card = cards[cardIndex];
    const directory = card?.closest('.directory');
    const bg = document.getElementById('global-bg-video');
    const record: LeaveRecord = { atLeave: null, frames: [], done: false };
    (window as unknown as { __leaveRecord: LeaveRecord }).__leaveRecord = record;
    if (!card || !directory || !bg) {
      record.done = true;
      return;
    }
    const hiddenTitles = () =>
      cards.filter((el) => getComputedStyle(el).visibility === 'hidden').length;
    card.addEventListener(
      'mouseleave',
      () => {
        const leaveAt = performance.now();
        const siblingTransitions = cards
          .filter((el) => el !== card)
          .map((el): SiblingTransition => {
            const transition = dimmed(el)
              .getAnimations()
              .find(
                (animation) =>
                  animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
              );
            const effect = transition?.effect as KeyframeEffect | null | undefined;
            if (!effect) {
              return { found: false, delay: null, endOpacity: null };
            }
            const keyframes = effect.getKeyframes();
            return {
              found: true,
              delay: Number(effect.getTiming().delay ?? 0),
              endOpacity: String(keyframes.at(-1)?.opacity ?? ''),
            };
          });
        record.atLeave = {
          dimClass: directory.classList.contains('directory--sibling-hover'),
          hiddenTitles: hiddenTitles(),
          siblingTransitions,
        };
        const sample = () => {
          const frame: LeaveFrame = {
            t: performance.now() - leaveAt,
            bgOpacity: Number(getComputedStyle(bg).opacity),
            minTitleOpacity: Math.min(
              ...cards.map((el) => Number(getComputedStyle(dimmed(el)).opacity))
            ),
            hiddenTitles: hiddenTitles(),
            hasBg: directory.classList.contains('has-bg'),
          };
          record.frames.push(frame);
          const settled = frame.bgOpacity < 0.01 && frame.minTitleOpacity > 0.99 && !frame.hasBg;
          if (settled || record.frames.length > 600) {
            record.done = true;
            return;
          }
          requestAnimationFrame(sample);
        };
        sample();
      },
      { once: true }
    );
  }, index);
}

async function readLeaveRecord(page: Page): Promise<LeaveRecord> {
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as { __leaveRecord: LeaveRecord }).__leaveRecord.done)
    )
    .toBe(true);
  return page.evaluate(() => (window as unknown as { __leaveRecord: LeaveRecord }).__leaveRecord);
}

async function bgOpacity(page: Page): Promise<number> {
  return page.locator('#global-bg-video').evaluate((el) => Number(getComputedStyle(el).opacity));
}

async function centerOf(page: Page, index: number) {
  const box = await page.locator('.video-hover-trigger').nth(index).boundingBox();
  if (!box) {
    throw new Error(`título ${index} sem caixa`);
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

type GapScan = {
  /** Pontos do vão entre as caixas que não caem em nenhum título. */
  holes: { x: number; y: number }[];
  total: number;
  /** Altura do vão entre os links dos dois títulos (zero no desktop, #719). */
  gap: number;
  /** `top` resolvido do `::after` do título de baixo (área de hover encostada). */
  afterTop: number;
  /** Um ponto do vão fora do texto dos títulos (cai no próprio link ou em nada). */
  bareSpot: { x: number; y: number } | null;
  upperCenterY: number;
  lowerCenterY: number;
};

/**
 * Varre, numa grade de 8 × 0,5 px, o vão vertical entre o texto dos títulos `upper` e `lower` (as
 * caixas dos rótulos, na faixa horizontal comum aos dois) com `elementFromPoint`. O texto passa
 * da caixa e cobre parte do vão; o resto é de algum título por causa da área de hover: no desktop
 * (#719) cada link é a linha inteira e os links se encostam; no celular, a área encostada do
 * `::after` (#527) cobre o vão entre os links.
 */
async function scanGap(page: Page, upper: number, lower: number): Promise<GapScan> {
  return page.evaluate(
    ({ i, j }) => {
      const cards = [...document.querySelectorAll<HTMLElement>('.video-hover-trigger')];
      const label = (card: HTMLElement) =>
        (card.querySelector('.project-card__label') ?? card).getBoundingClientRect();
      const a = label(cards[i]);
      const b = label(cards[j]);
      const linkGap =
        cards[j].getBoundingClientRect().top - cards[i].getBoundingClientRect().bottom;
      const left = Math.max(a.left, b.left);
      const right = Math.min(a.right, b.right);
      const holes: { x: number; y: number }[] = [];
      let total = 0;
      let bareSpot: { x: number; y: number } | null = null;
      for (let x = left + 1; x < right; x += 8) {
        for (let y = a.bottom + 0.25; y < b.top; y += 0.5) {
          total += 1;
          const hit = document.elementFromPoint(x, y);
          const card = hit?.closest('.video-hover-trigger');
          if (!card) {
            holes.push({ x, y });
          }
          if (!bareSpot && (!card || hit === card)) {
            bareSpot = { x, y };
          }
        }
      }
      return {
        holes,
        total,
        gap: linkGap,
        afterTop: Number.parseFloat(getComputedStyle(cards[j], '::after').top),
        bareSpot,
        upperCenterY: a.top + a.height / 2,
        lowerCenterY: b.top + b.height / 2,
      };
    },
    { i: upper, j: lower }
  );
}

const haloOf = (page: Page, index: number) =>
  page.locator('.video-hover-trigger').nth(index).locator('.project-card__title .halo-title__halo');

// #527 (decisão do dono, 18/11/2026): no hover com o mouse os irmãos esmaecem (opacidade 0,2)
// e continuam visíveis e recebendo o mouse; no `mouseleave` voltam na hora, sem esperar o
// fundo, que some depois (80 ms de debounce + 0,2 s). O halo fica em todos os títulos enquanto
// o fundo existe. Só desktop com mouse.
test.describe('Directory sibling dim on hover (#527)', () => {
  test.skip(({ isMobile }) => isMobile, 'hover de mouse, só no desktop');

  test('/branding: hovering one title dims siblings, keeps them hoverable and the layout', async ({
    page,
  }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await expect(cards).toHaveCount(3);
    const restBox = await cards.nth(1).boundingBox();

    await cards.nth(0).hover();

    await expect(cards.nth(0).locator('.project-card__label')).toHaveCSS('opacity', '1');
    for (const index of [1, 2]) {
      await expect(cards.nth(index)).toHaveCSS('visibility', 'visible');
      await expect(cards.nth(index).locator('.project-card__label')).toHaveCSS('opacity', '0.2');
      await expect(cards.nth(index).locator('.project-card__label')).toHaveCSS(
        'transition-duration',
        '0.12s'
      );
    }

    const dimBox = await cards.nth(1).boundingBox();
    expect(Math.abs((dimBox?.y ?? 0) - (restBox?.y ?? 0))).toBeLessThan(2);

    const center = await centerOf(page, 1);
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y)?.closest('.video-hover-trigger');
      return el ? [...document.querySelectorAll('.video-hover-trigger')].indexOf(el) : -1;
    }, center);
    expect(hit).toBe(1);
  });

  for (const path of ['/branding', '/trabalhos'] as const) {
    test(`${path}: com hover no case 2, as linhas entre os cases não esmaecem (#721)`, async ({
      page,
    }) => {
      await mockHoverImages(page);
      await page.goto(path);
      const cards = page.locator('.video-hover-trigger');
      await expect(cards).toHaveCount(3);

      await cards.nth(1).hover();
      // Título e ano dos irmãos esmaecem (#527)…
      await expect(cards.nth(0).locator('.project-card__label')).toHaveCSS('opacity', '0.2');
      await expect(cards.nth(0).locator('.project-card__year')).toHaveCSS('opacity', '0.2');
      // …mas a linha fina de cada case (o `::before` do link) fica com a opacidade de repouso,
      // igual nas duas: nem o link nem a linha esmaecem.
      const ruleOpacity = await cards.evaluateAll((els) =>
        els
          .slice(0, -1)
          .map(
            (el) =>
              Number(getComputedStyle(el).opacity) *
              Number(getComputedStyle(el, '::before').opacity)
          )
      );
      expect(ruleOpacity).toEqual([1, 1]);
    });

    test(`${path}: every spot between two titles belongs to one of them`, async ({ page }) => {
      await mockHoverImages(page);
      await page.goto(path);

      const cards = page.locator('.video-hover-trigger');
      await expect(cards).toHaveCount(3);
      for (const [upper, lower] of [
        [0, 1],
        [1, 2],
      ] as const) {
        const scan = await scanGap(page, upper, lower);
        expect(scan.total).toBeGreaterThan(0);
        expect(scan.holes.slice(0, 5), `pontos fora dos títulos entre ${upper} e ${lower}`).toEqual(
          []
        );
        if (isDesktop(page)) {
          // Desktop (#719): cada link é a linha inteira, e os links se encostam sem se sobrepor.
          expect(scan.gap, `vão entre os links ${upper} e ${lower}`).toBeGreaterThanOrEqual(0);
          expect(scan.gap, `vão entre os links ${upper} e ${lower}`).toBeLessThanOrEqual(0.5);
        } else {
          // As áreas de hover se encostam sem se sobrepor: cada uma cresce meio vão.
          expect(Math.abs(scan.afterTop + scan.gap / 2)).toBeLessThan(0.5);
        }
      }

      // Com o mouse parado no vão, fora do texto, a lista continua esmaecida.
      const scan = await scanGap(page, 0, 1);
      expect(scan.bareSpot, 'ponto do vão fora do texto').not.toBeNull();
      const spot = scan.bareSpot ?? { x: 0, y: 0 };
      await page.mouse.move(spot.x, scan.upperCenterY);
      await expect(cards.nth(0)).toHaveClass(/\bis-hovered\b/);
      await page.mouse.move(spot.x, spot.y, { steps: 4 });
      await expect(page.locator('.directory')).toHaveClass(/\bdirectory--sibling-hover\b/);
    });
  }

  test('crossing slowly from one title to the next never lights the whole list', async ({
    page,
  }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await expect(cards).toHaveCount(3);
    const scan = await scanGap(page, 0, 1);
    expect(scan.bareSpot, 'ponto do vão fora do texto').not.toBeNull();
    const x = scan.bareSpot?.x ?? 0;

    await page.mouse.move(x, scan.upperCenterY);
    await expect(cards.nth(0)).toHaveClass(/\bis-hovered\b/);
    const lit: number[] = [];
    for (let y = scan.upperCenterY; y <= scan.lowerCenterY; y += 1) {
      await page.mouse.move(x, y);
      const dimmed = await page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            requestAnimationFrame(() =>
              resolve(
                document
                  .querySelector('.directory')
                  ?.classList.contains('directory--sibling-hover') ?? false
              )
            );
          })
      );
      if (!dimmed) {
        lit.push(Math.round(y));
      }
    }
    expect(lit, 'posições do mouse em que a lista inteira acendeu').toEqual([]);
    await expect(cards.nth(1)).toHaveClass(/\bis-hovered\b/);
  });

  for (const path of ['/branding', '/trabalhos', '/en/branding', '/en/trabalhos'] as const) {
    test(`${path}: titles come back on mouseleave, before the background is gone`, async ({
      page,
    }) => {
      await mockHoverImages(page);
      await page.goto(path);

      const cards = page.locator('.video-hover-trigger');
      await expect(cards).toHaveCount(3);
      await cards.nth(0).hover();
      await expect(cards.nth(1).locator('.project-card__label')).toHaveCSS('opacity', '0.2');
      await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0.99);

      // Halo em todos os títulos enquanto o fundo está visível.
      for (const index of [0, 1, 2]) {
        await expect(haloOf(page, index)).toHaveCSS('opacity', '1');
      }

      await recordAfterLeave(page, 0);
      await page.mouse.move(2, 2);
      const record = await readLeaveRecord(page);

      // No mesmo quadro do mouseleave: nada esmaecido nem escondido.
      // E a volta dos irmãos já começou, sem atraso, em direção à opacidade 1.
      const back: SiblingTransition = { found: true, delay: 0, endOpacity: '1' };
      expect(record.atLeave).toEqual({
        dimClass: false,
        hiddenTitles: 0,
        siblingTransitions: [back, back],
      });
      expect(record.frames.filter((frame) => frame.hiddenTitles > 0)).toEqual([]);
      // Halo enquanto existe fundo.
      expect(record.frames.filter((frame) => frame.bgOpacity > 0.01 && !frame.hasBg)).toEqual([]);

      // Sem teto de relógio: a prova de que os títulos voltam sem esperar o fundo é o
      // `atLeave` acima (a classe sai no próprio mouseleave e a CSSTransition de opacidade de
      // cada irmão já existe ali, sem atraso, indo para 1), mais o `transition-duration` de
      // 0,12 s do teste de esmaecer. Os tempos de relógio dependem da carga da máquina: com
      // load average 11-14, a volta dos títulos levou de 205 a 1202 ms depois do primeiro
      // quadro em que aparecia, e o fundo depende do mesmo requestAnimationFrame (GSAP) e do
      // setTimeout do debounce. A saída de 0,2 s power2.out do fundo é conferida, sem relógio,
      // no unitário de hover-background-media (HOVER_BG_FADE_OUT). Aqui fica só que os dois
      // chegam ao fim.
      const titlesBack = record.frames.find((frame) => frame.minTitleOpacity > 0.99);
      const bgGone = record.frames.find((frame) => frame.bgOpacity < 0.01);
      expect(titlesBack, 'os títulos voltaram').toBeDefined();
      expect(bgGone, 'o fundo sumiu').toBeDefined();

      await expect(page.locator('.directory')).not.toHaveClass(/\bhas-bg\b/);
      for (const index of [1, 2]) {
        await expect(haloOf(page, index)).toHaveCSS('opacity', '0');
      }
    });
  }

  test('moving straight from one title to the next hovers it and swaps the background', async ({
    page,
  }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await cards.nth(0).hover();
    await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0.99);

    const next = await centerOf(page, 1);
    await page.mouse.move(next.x, next.y, { steps: 6 });

    await expect(cards.nth(1)).toHaveClass(/\bis-hovered\b/);
    await expect(cards.nth(0)).not.toHaveClass(/\bis-hovered\b/);
    await expect(cards.nth(0).locator('.project-card__label')).toHaveCSS('opacity', '0.2');
    await expect(cards.nth(2).locator('.project-card__label')).toHaveCSS('opacity', '0.2');

    const nextSrc = await cards.nth(1).evaluate((el) => (el as HTMLElement).dataset.videoSrc ?? '');
    expect(nextSrc).not.toBe('');
    await expect
      .poll(() =>
        page
          .locator('#global-bg-video')
          .evaluate((el: HTMLImageElement, src) => el.src.startsWith(src), nextSrc)
      )
      .toBe(true);
    await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0.99);
    // A troca A→B não derruba o halo dos outros títulos.
    await expect(haloOf(page, 0)).toHaveCSS('opacity', '1');
    await expect(haloOf(page, 2)).toHaveCSS('opacity', '1');

    // Depois da troca, o halo ainda sai quando o fundo some.
    await page.mouse.move(2, 2);
    await expect.poll(() => bgOpacity(page)).toBe(0);
    await expect(page.locator('.directory')).not.toHaveClass(/\bhas-bg\b/);
    for (const index of [0, 2]) {
      await expect(haloOf(page, index)).toHaveCSS('opacity', '0');
    }
  });

  test('re-hover mid-fade dims siblings for the new title and keeps the halo', async ({ page }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await cards.nth(0).hover();
    await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0.99);

    await page.mouse.move(2, 2);
    await cards.nth(1).hover();

    await expect(cards.nth(1).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect(cards.nth(0).locator('.project-card__label')).toHaveCSS('opacity', '0.2');
    await expect(cards.nth(2).locator('.project-card__label')).toHaveCSS('opacity', '0.2');
    await expect(page.locator('.directory')).toHaveClass(/\bhas-bg\b/);
    await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0.99);
  });

  test('reduced motion dims and restores without transition', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    const duration = await cards
      .nth(1)
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).transitionDuration));
    expect(duration).toBeLessThan(0.001);

    await cards.nth(0).hover();
    await expect(cards.nth(1).locator('.project-card__label')).toHaveCSS('opacity', '0.2');
    await expect.poll(() => bgOpacity(page)).toBe(1);

    await page.mouse.move(2, 2);
    await expect(cards.nth(1).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect(cards.nth(2).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect.poll(() => bgOpacity(page)).toBe(0);
  });
});

// Fora do hover de mouse: imagem que falha, teclado e toque valem em todos os projetos.
test.describe('Directory list without mouse hover (#527)', () => {
  test('failed hover image does not fade in and restores siblings on leave', async ({ page }) => {
    await page.route('**/hover/*.jpg*', async (route) => {
      await route.fulfill({ status: 404, body: 'missing' });
    });
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    const bg = page.locator('#global-bg-video');
    const fadeOut = page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          window.addEventListener('video-fade-out-complete', () => resolve(), { once: true });
        })
    );

    await cards.nth(0).hover();
    await fadeOut;

    await expect.poll(() => bgOpacity(page)).toBe(0);
    await expect
      .poll(async () => bg.evaluate((el: HTMLImageElement) => el.getAttribute('src')))
      .toBeNull();

    await page.mouse.move(2, 2);
    await expect(cards.nth(1).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect(cards.nth(2).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect(page.locator('.directory')).not.toHaveClass(/\bhas-bg\b/);
  });

  test('keyboard focus should keep siblings visible so Tab still reaches them', async ({
    page,
  }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await cards.nth(0).focus();

    for (const index of [1, 2]) {
      await expect(cards.nth(index)).toHaveCSS('visibility', 'visible');
      await expect(cards.nth(index).locator('.project-card__label')).toHaveCSS('opacity', '1');
    }

    const bg = page.locator('#global-bg-video');
    await expect
      .poll(async () => bg.evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
    await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0);

    await page.keyboard.press('Tab');
    await expect(cards.nth(1)).toBeFocused();

    await cards.nth(1).evaluate((el) => (el as HTMLElement).blur());
    await expect.poll(() => bgOpacity(page)).toBe(0);
  });
});

// Toque: o CI roda só o projeto chromium, então o celular é emulado aqui (#527). O tap gera
// o mouseenter de compatibilidade, mas sem `(hover: hover)` nada esmaece.
test.describe('Directory list on touch (#527)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 851 } });
  // O Firefox não aceita isMobile: este pulo vem logo depois do isMobile por causa da guarda
  // do #436 (scripts/ci/e2e-firefox-mobile.test.mjs). O toque é medido no Chromium, o do CI.
  test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');
  test.skip(({ browserName }) => browserName !== 'chromium', 'isMobile só no Chromium aqui');

  test('a tap on touch does not dim the siblings', async ({ page }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    // O tap só vale depois que o VideoHoverTrigger ligou os listeners (astro:page-load).
    await expect(cards.nth(0)).toHaveAttribute('data-hover-bound', 'true');
    // O toque vira click no link; aqui só importa o estado da lista, não a navegação. O
    // Chromium emulado manda mouseenter e, logo depois do click, mouseleave: o estado é lido
    // no próprio mouseenter, num listener que roda depois do do componente. Lá, as transições
    // de opacidade são contadas e terminadas (`finish`) antes de ler o estilo: sem isso, uma
    // transição recém-criada ainda mostraria a opacidade de partida, 1.
    await page.evaluate(() => {
      window.addEventListener('click', (event) => event.preventDefault(), { capture: true });
      const all = [...document.querySelectorAll<HTMLElement>('.video-hover-trigger')];
      const [first, ...siblings] = all;
      const w = window as unknown as { __onTap?: unknown };
      first?.addEventListener(
        'mouseenter',
        () => {
          w.__onTap = {
            dimClass: !!first.closest('.directory--sibling-hover'),
            siblings: siblings.map((el) => {
              const transitions = el
                .getAnimations()
                .filter(
                  (animation) =>
                    animation instanceof CSSTransition && animation.transitionProperty === 'opacity'
                );
              for (const animation of el.getAnimations()) {
                animation.finish();
              }
              const style = getComputedStyle(el);
              return {
                opacityTransitions: transitions.length,
                visibility: style.visibility,
                opacity: style.opacity,
              };
            }),
          };
        },
        { once: true }
      );
    });

    await cards.nth(0).tap();

    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __onTap?: unknown }).__onTap ?? null))
      .toEqual({
        // Testemunha de que o mouseenter de compatibilidade chegou e o componente marcou a lista...
        dimClass: true,
        // ...mas sem `(hover: hover) and (pointer: fine)` nada esmaece, transiciona nem some.
        siblings: [
          { opacityTransitions: 0, visibility: 'visible', opacity: '1' },
          { opacityTransitions: 0, visibility: 'visible', opacity: '1' },
        ],
      });
  });
});

test.describe('Return button contrast on directory hover', { tag: '@r2-media' }, () => {
  // A mídia vem do R2 real, e o download dela não tem prazo (#650: numa CI sob carga, 5 s para um
  // JPEG de 70 KB). Cada teste espera o fundo mostrar a mídia já baixada; o prazo do
  // `data-hover-bg` conta daí e cobre a amostra (o `fetch` dela limitado a 1,5 s) e a
  // decodificação, não o download da mídia do fundo.
  test('should switch voltar to light text on a dark hover (langart)', async ({ page }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await expect(btn).not.toHaveAttribute('data-hover-bg');

    await hoverUntilMediaLoaded(page, page.locator('.video-hover-trigger').first());

    await expect(btn).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });
    await expect(btn).toHaveCSS('color', 'rgb(245, 245, 240)');
  });

  test('should keep voltar dark on a light hover (leticia)', async ({ page }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await hoverUntilMediaLoaded(page, page.locator('.video-hover-trigger').nth(1));

    await expect(btn).toHaveAttribute('data-hover-bg', 'light', { timeout: 4000 });
    await expect(btn).toHaveCSS('color', 'rgb(26, 26, 26)');
  });

  test('should restore voltar after leaving hover', async ({ page }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await hoverUntilMediaLoaded(page, page.locator('.video-hover-trigger').first());
    await expect(btn).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });

    await page.mouse.move(2, 2);
    await expect(btn).not.toHaveAttribute('data-hover-bg', { timeout: 2000 });
    await expect(btn).toHaveCSS('color', 'rgb(26, 26, 26)');
  });
});

test.describe('Heading hierarchy on directories (item 7.15)', () => {
  test('Branding and Trabalhos should expose an h1', async ({ page }) => {
    await page.goto('/branding');
    await expect(page.locator('h1.visually-hidden')).toHaveText('Branding');

    await page.goto('/trabalhos');
    await expect(page.locator('h1.visually-hidden')).toHaveText('Trabalhos Selecionados');
  });
});

test.describe('Showcase stubs (item 7.1)', () => {
  for (const slug of [
    'langart',
    'leticia-piercer',
    'catarine-camargo',
    'fylhas-do-dragao',
    'a-leste',
    'djs-gostosas',
  ]) {
    test(`/showcase/${slug} should return 200`, async ({ page }) => {
      const response = await page.goto(`/showcase/${slug}`);
      expect(response?.status()).toBe(200);
      await expect(page.locator('.showcase-media').first()).toBeVisible();
    });
  }
});
