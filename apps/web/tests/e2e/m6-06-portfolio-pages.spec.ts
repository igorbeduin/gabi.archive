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

type LeaveRecord = {
  atLeave: {
    hiddenTitles: number;
    minTitleOpacity: number;
  } | null;
  frames: LeaveFrame[];
  done: boolean;
};

/**
 * Grava, a cada quadro depois do `mouseleave` do título `index`, a opacidade do fundo, a
 * menor opacidade entre os títulos, quantos estão com `visibility: hidden` e se a lista
 * tem `has-bg` (halo). O listener entra depois do do componente, então `atLeave` é o
 * estado no mesmo quadro do `mouseleave`.
 */
async function recordAfterLeave(page: Page, index: number) {
  await page.evaluate((cardIndex) => {
    const cards = [...document.querySelectorAll<HTMLElement>('.video-hover-trigger')];
    // A opacidade é a do conteúdo do link (título e número), onde o #527 punha o 0,2 (#720).
    const labelOf = (el: HTMLElement) =>
      el.querySelector<HTMLElement>('.project-card__label') ?? el;
    const minTitleOpacity = () =>
      Math.min(...cards.map((el) => Number(getComputedStyle(labelOf(el)).opacity)));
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
        record.atLeave = { hiddenTitles: hiddenTitles(), minTitleOpacity: minTitleOpacity() };
        const sample = () => {
          const frame: LeaveFrame = {
            t: performance.now() - leaveAt,
            bgOpacity: Number(getComputedStyle(bg).opacity),
            minTitleOpacity: minTitleOpacity(),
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
      for (let x = left + 1; x < right; x += 8) {
        for (let y = a.bottom + 0.25; y < b.top; y += 0.5) {
          total += 1;
          const hit = document.elementFromPoint(x, y);
          const card = hit?.closest('.video-hover-trigger');
          if (!card) {
            holes.push({ x, y });
          }
        }
      }
      return {
        holes,
        total,
        gap: linkGap,
        afterTop: Number.parseFloat(getComputedStyle(cards[j], '::after').top),
      };
    },
    { i: upper, j: lower }
  );
}

const haloOf = (page: Page, index: number) =>
  page.locator('.video-hover-trigger').nth(index).locator('.project-card__title .halo-title__halo');

// #527 (decisão do dono, 18/11/2026) e #720 (06/12/2026): no hover com o mouse os irmãos
// continuam visíveis e recebendo o mouse. Desde a #720 eles não esmaecem mais (o `opacity: 0.2`
// do #527 saiu): ficam opacos o tempo todo. O fundo some depois do `mouseleave` (80 ms de
// debounce + 0,2 s). Nestes testes o case em foco não tem cor da fonte (só o terceiro do fixture
// tem, `directory-text-color.spec.ts`), e o halo branco fica em todos os títulos enquanto o fundo
// existe. Só desktop com mouse.
test.describe('Directory siblings on hover (#527, #720)', () => {
  test.skip(({ isMobile }) => isMobile, 'hover de mouse, só no desktop');

  test('/branding: hovering one title keeps siblings opaque, hoverable and the layout', async ({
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
      // #720: sem a transparência do #527 sobre o fundo.
      await expect(cards.nth(index).locator('.project-card__label')).toHaveCSS('opacity', '1');
    }

    const hoverBox = await cards.nth(1).boundingBox();
    expect(Math.abs((hoverBox?.y ?? 0) - (restBox?.y ?? 0))).toBeLessThan(2);

    const center = await centerOf(page, 1);
    const hit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y)?.closest('.video-hover-trigger');
      return el ? [...document.querySelectorAll('.video-hover-trigger')].indexOf(el) : -1;
    }, center);
    expect(hit).toBe(1);
  });

  for (const path of ['/branding', '/trabalhos'] as const) {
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
    });
  }

  for (const path of ['/branding', '/trabalhos', '/en/branding', '/en/trabalhos'] as const) {
    test(`${path}: no title dims or hides around mouseleave, and the halo lasts the background`, async ({
      page,
    }) => {
      await mockHoverImages(page);
      await page.goto(path);

      const cards = page.locator('.video-hover-trigger');
      await expect(cards).toHaveCount(3);
      await cards.nth(0).hover();
      await expect(cards.nth(1).locator('.project-card__label')).toHaveCSS('opacity', '1');
      await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0.99);

      // Halo em todos os títulos enquanto o fundo está visível.
      for (const index of [0, 1, 2]) {
        await expect(haloOf(page, index)).toHaveCSS('opacity', '1');
      }

      await recordAfterLeave(page, 0);
      await page.mouse.move(2, 2);
      const record = await readLeaveRecord(page);

      // No mesmo quadro do mouseleave: nada esmaecido nem escondido (#720: sem o 0,2 do #527).
      expect(record.atLeave).toEqual({ hiddenTitles: 0, minTitleOpacity: 1 });
      expect(record.frames.filter((frame) => frame.hiddenTitles > 0)).toEqual([]);
      // Em nenhum quadro da saída um título ficou transparente.
      expect(record.frames.filter((frame) => frame.minTitleOpacity < 0.99)).toEqual([]);
      // Halo enquanto existe fundo.
      expect(record.frames.filter((frame) => frame.bgOpacity > 0.01 && !frame.hasBg)).toEqual([]);

      // Sem teto de relógio: os tempos dependem da carga da máquina. A saída de 0,2 s power2.out
      // do fundo é conferida, sem relógio, no unitário de hover-background-media
      // (HOVER_BG_FADE_OUT). Aqui fica só que ele chega ao fim.
      const bgGone = record.frames.find((frame) => frame.bgOpacity < 0.01);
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
    await expect(cards.nth(0).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect(cards.nth(2).locator('.project-card__label')).toHaveCSS('opacity', '1');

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

  test('re-hover mid-fade keeps siblings opaque and the halo', async ({ page }) => {
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    await cards.nth(0).hover();
    await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0.99);

    await page.mouse.move(2, 2);
    await cards.nth(1).hover();

    await expect(cards.nth(1)).toHaveClass(/\bis-hovered\b/);
    await expect(cards.nth(1).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect(cards.nth(0).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect(cards.nth(2).locator('.project-card__label')).toHaveCSS('opacity', '1');
    await expect(page.locator('.directory')).toHaveClass(/\bhas-bg\b/);
    await expect(haloOf(page, 0)).toHaveCSS('opacity', '1');
    await expect.poll(() => bgOpacity(page)).toBeGreaterThan(0.99);
  });

  test('reduced motion: siblings stay opaque, without transition', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockHoverImages(page);
    await page.goto('/branding');

    const cards = page.locator('.video-hover-trigger');
    const duration = await cards
      .nth(1)
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).transitionDuration));
    expect(duration).toBeLessThan(0.001);

    await cards.nth(0).hover();
    await expect(cards.nth(0)).toHaveClass(/\bis-hovered\b/);
    await expect(cards.nth(1).locator('.project-card__label')).toHaveCSS('opacity', '1');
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

/** WCAG AA para texto normal. */
const AA = 4.5;

/**
 * Contraste WCAG da cor do controle do canto (`selector`) contra a média do fundo atrás dele: o
 * recorte do controle com a fileira do canto escondida (sem o glifo e sem o halo). É a mesma base
 * da heurística (`hover-luminance`, a média da região), medida na tela; o halo
 * (`_chrome-halo.scss`) não entra na conta.
 */
async function backdropContrast(page: Page, selector: string): Promise<number> {
  const btn = page.locator(selector);
  const box = await btn.boundingBox();
  if (!box) {
    throw new Error(`${selector} não tem caixa`);
  }
  const color = await btn.evaluate((el) => getComputedStyle(el).color);
  const hide = await page.addStyleTag({
    content: '.global-return, .global-return * { visibility: hidden !important; }',
  });
  const png = await page.screenshot({ clip: box, animations: 'disabled' });
  await hide.evaluate((el) => (el as Element).remove());
  return page.evaluate(
    async ({ base64, color }) => {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('sem contexto 2d');
      }
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      const linear = (v: number) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (r: number, g: number, b: number) =>
        0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) {
        sum += luminance(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
      }
      const back = sum / (data.length / 4);
      const [r, g, b] = (color.match(/\d+/g) ?? []).map(Number);
      const text = luminance(r ?? 0, g ?? 0, b ?? 0);
      return (Math.max(back, text) + 0.05) / (Math.min(back, text) + 0.05);
    },
    { base64: png.toString('base64'), color }
  );
}

test.describe('Return button contrast on directory hover', { tag: '@r2-media' }, () => {
  // A mídia vem do R2 real, e o download dela não tem prazo (#650: numa CI sob carga, 5 s para um
  // JPEG de 70 KB). Cada teste espera o fundo mostrar a mídia já baixada; o prazo do
  // `data-hover-bg` conta daí e cobre a amostra (o `fetch` dela limitado a 1,5 s) e a
  // decodificação, não o download da mídia do fundo.
  //
  // Expectativa por viewport (#757). A mídia cobre a tela com `object-fit: cover`, e o que fica
  // atrás do canto depende da proporção da tela. No desktop (1280×720) o canto cai no preto da
  // Langart e no claro da Leticia. No celular (Pixel 5, 393×727) a tela em pé corta o meio da
  // mídia deitada: na Langart o "voltar" fica no cartão creme e a casinha e o globo no preto; na
  // Leticia o "voltar" fica no vinho. Por isso cada controle tem a sua amostra, e o "voltar" no
  // celular é o oposto do desktop. Em qualquer viewport, o texto dele tem contraste AA com o fundo.
  test('voltar follows the backdrop on the langart hover (per viewport)', async ({
    page,
    isMobile,
  }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await expect(btn).not.toHaveAttribute('data-hover-bg');

    await hoverUntilMediaLoaded(page, page.locator('.video-hover-trigger').first());

    if (isMobile) {
      // Celular: o "voltar" no creme, a casinha no preto.
      await expect(btn).toHaveAttribute('data-hover-bg', 'light', { timeout: 4000 });
      await expect(btn).toHaveCSS('color', 'rgb(26, 26, 26)');
      await expect(page.locator('#home-button')).toHaveAttribute('data-hover-bg', 'dark');
      // A cor da casinha tem transição (`$transition-fast`): medida logo depois do atributo, ela
      // ainda saía escura e dava ~1,5:1 numa a cada três rodadas (#760). Espera a cor final.
      await expect(page.locator('#home-button')).toHaveCSS('color', 'rgb(245, 245, 240)');
      // A casinha no preto ficava a 1,2:1 com a amostra da fileira inteira.
      expect(await backdropContrast(page, '#home-button')).toBeGreaterThanOrEqual(AA);
    } else {
      await expect(btn).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });
      await expect(btn).toHaveCSS('color', 'rgb(245, 245, 240)');
    }
    expect(await backdropContrast(page, '#return-button')).toBeGreaterThanOrEqual(AA);
  });

  test('voltar follows the backdrop on the leticia hover (per viewport)', async ({
    page,
    isMobile,
  }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await hoverUntilMediaLoaded(page, page.locator('.video-hover-trigger').nth(1));

    if (isMobile) {
      // Celular: o "voltar" no vinho; com a amostra da fileira inteira ele ficava escuro (2,3:1).
      await expect(btn).toHaveAttribute('data-hover-bg', 'dark', { timeout: 4000 });
      await expect(btn).toHaveCSS('color', 'rgb(245, 245, 240)');
    } else {
      await expect(btn).toHaveAttribute('data-hover-bg', 'light', { timeout: 4000 });
      await expect(btn).toHaveCSS('color', 'rgb(26, 26, 26)');
    }
    expect(await backdropContrast(page, '#return-button')).toBeGreaterThanOrEqual(AA);
  });

  test('should restore voltar after leaving hover', async ({ page, isMobile }) => {
    await page.goto('/branding');

    const btn = page.locator('#return-button');
    await hoverUntilMediaLoaded(page, page.locator('.video-hover-trigger').first());
    const home = page.locator('#home-button');
    await expect(btn).toHaveAttribute('data-hover-bg', isMobile ? 'light' : 'dark', {
      timeout: 4000,
    });
    // No celular quem fica claro é a casinha (no preto da Langart), e é ela que tem de voltar.
    await expect(home).toHaveAttribute('data-hover-bg', 'dark');

    await page.mouse.move(2, 2);
    await expect(btn).not.toHaveAttribute('data-hover-bg', { timeout: 2000 });
    await expect(home).not.toHaveAttribute('data-hover-bg');
    await expect(btn).toHaveCSS('color', 'rgb(26, 26, 26)');
    await expect(home).toHaveCSS('color', 'rgb(26, 26, 26)');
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
