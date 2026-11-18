import { HOME_FIT_FACTOR } from '../../src/components/pages-content/Home/components/HomeSection/home-fit';
import { settleHome, settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #330: em telas de notebook a Home não cabia na janela (colagem cortada no topo e menu abaixo da
 * dobra, sem rolagem para alcançá-lo). A Home escala por inteiro para caber, com escala máxima 1.
 */
const SHORT_VIEWPORTS = [
  { width: 1280, height: 657 },
  { width: 1280, height: 720 },
  { width: 1366, height: 650 },
  { width: 1440, height: 790 },
] as const;

const PATHS = ['/', '/en'] as const;

type Box = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  /** O link é o que recebe o clique no centro da própria caixa (nada por cima). */
  hit: boolean;
};

async function measureHome(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const toBox = (el: Element): Box => {
      const r = el.getBoundingClientRect();
      const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        top: r.top,
        bottom: r.bottom,
        left: r.left,
        right: r.right,
        width: r.width,
        hit: target != null && (target === el || el.contains(target)),
      };
    };
    const stage = document.querySelector('[data-home-section="stage"]');
    const hint = document.querySelector('[data-home-section="hint"]');
    const links = [...document.querySelectorAll('.collage__nav a')];
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      stage: stage ? toBox(stage) : null,
      hint: hint ? toBox(hint) : null,
      links: links.map(toBox),
    };
  });
}

function inside(box: Box, viewport: { w: number; h: number }) {
  return box.top >= 0 && box.left >= 0 && box.bottom <= viewport.h && box.right <= viewport.w;
}

test.describe('Home cabe na janela (#330)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  for (const path of PATHS) {
    for (const viewport of SHORT_VIEWPORTS) {
      test(`${path} em ${viewport.width}×${viewport.height}: colagem, dica e menu inteiros`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await settleHome(page);

        const m = await measureHome(page);
        expect(m.stage).not.toBeNull();
        expect(m.hint).not.toBeNull();
        expect(m.links.length).toBeGreaterThanOrEqual(6);

        expect(m.stage?.top ?? -1).toBeGreaterThanOrEqual(0);
        expect(m.hint && inside(m.hint, m.viewport)).toBe(true);
        for (const link of m.links) {
          expect(inside(link, m.viewport), JSON.stringify(link)).toBe(true);
          expect(link.hit, JSON.stringify(link)).toBe(true);
        }
      });
    }
  }

  test('em 1920×1080 a composição fica a 85% do desenho, centrada (#375)', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);

    await expect(page.locator('[data-home-sections]')).toHaveAttribute('data-home-scale', '0.85');
    // Quadro do Figma (#352): colagem 1920 × 866, apresentada a 0,85 em torno do centro.
    const box = await page
      .locator('[data-home-section="stage"]')
      .evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(box.width).toBeCloseTo(1920 * 0.85, 0);
    expect(box.height).toBeCloseTo(866 * 0.85, 0);
    expect(box.left + box.width / 2).toBeCloseTo(960, 0);
  });
});

const PHONE_VIEWPORTS = [
  { width: 393, height: 727 },
  { width: 360, height: 640 },
] as const;

test.describe('Home no celular (#312)', () => {
  test.use({ hasTouch: true, isMobile: true });
  test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  for (const path of PATHS) {
    for (const viewport of PHONE_VIEWPORTS) {
      test(`${path} em ${viewport.width}×${viewport.height}: menu inteiro e dica fora do botão de contato`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await settleHome(page);

        const m = await measureHome(page);
        expect(m.links.length).toBeGreaterThanOrEqual(6);
        for (const link of m.links) {
          expect(inside(link, m.viewport), JSON.stringify(link)).toBe(true);
          expect(link.hit, JSON.stringify(link)).toBe(true);
        }

        // O fixture tem contatos (o R2 de produção ainda não, #269): o botão aparece.
        const contact = await page
          .locator('.contact-box__toggle')
          .evaluate((el) => el.getBoundingClientRect().toJSON());
        const hint = m.hint;
        expect(hint).not.toBeNull();
        if (hint) {
          expect(inside(hint, m.viewport)).toBe(true);
          const crosses =
            hint.left < contact.right &&
            hint.right > contact.left &&
            hint.top < contact.bottom &&
            hint.bottom > contact.top;
          expect(crosses, JSON.stringify({ hint, contact })).toBe(false);
        }
      });
    }
  }
});

test.describe('Edição com a Home encolhida (#330)', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 657 });
  });

  async function dragBy(
    page: import('@playwright/test').Page,
    selector: string,
    dx: number,
    dy: number
  ) {
    const target = page.locator(selector);
    const before = await target.boundingBox();
    if (!before) {
      throw new Error(`sem caixa: ${selector}`);
    }
    const x = before.x + before.width / 2;
    const y = before.y + before.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx / 2, y + dy / 2);
    await page.mouse.move(x + dx, y + dy);
    await page.mouse.up();
  }

  test('a peça da colagem acompanha o ponteiro', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    await page.goto('/');
    await settleHome(page);
    const scale = Number(
      await page.locator('[data-home-sections]').getAttribute('data-home-scale')
    );
    expect(scale).toBeLessThan(1);

    const piece = page.locator('[data-collage-editor-item="chaveiro"]');
    const inspector = page.locator('[data-collage-inspector="chaveiro"]');
    await inspector.locator('[data-collage-edit-toggle]').click();
    await expect(piece).toHaveAttribute('data-collage-editing', 'true');

    const before = await piece.boundingBox();
    await dragBy(page, '[data-collage-inspector="chaveiro"] [data-collage-drag-handle]', 60, 30);
    const after = await piece.boundingBox();
    expect(before).not.toBeNull();
    expect(after?.x).toBeCloseTo((before?.x ?? 0) + 60, 0);
    expect(after?.y).toBeCloseTo((before?.y ?? 0) + 30, 0);
  });

  test('a seção arrastada no debug acompanha o ponteiro', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    await page.goto('/');
    await settleHome(page);

    // Escala de antes do gesto: o fim do drag reajusta a escala, o meio não. 40 px de tela
    // viram 40 / escala px de desenho na posição salva.
    const scale = Number(
      await page.locator('[data-home-sections]').getAttribute('data-home-scale')
    );
    expect(scale).toBeLessThan(1);
    await dragBy(page, '[data-home-section="hint"] [data-home-section-drag]', 0, -40);
    const y = await page
      .locator('[data-home-section="hint"]')
      .evaluate((el) => Number.parseFloat(el.style.getPropertyValue('--home-section-y')));
    expect(y).toBeCloseTo(-40 / scale, 0);
  });
});

/** Escala e transform do shell da Home no instante da leitura. */
async function shellScale(page: import('@playwright/test').Page) {
  return page.locator('[data-home-sections]').evaluate((el: HTMLElement) => ({
    scale: el.dataset.homeScale ?? null,
    transform: el.style.transform,
  }));
}

test.describe('Escala antes da primeira pintura (#332)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  for (const viewport of [
    { width: 1280, height: 657 },
    { width: 1920, height: 1080 },
  ]) {
    test(`carga direta em ${viewport.width}×${viewport.height}: o HTML já chega escalado`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await settleHome(page);
      const final = await shellScale(page);
      expect(Number(final.scale)).toBeLessThan(1);

      // Sem os módulos do Astro (o init da Home nem roda): o que sobra é o que o navegador pinta
      // antes deles. A escala tem de ser a mesma que o init chega.
      await page.route(/\/_astro\/.*\.js(\?.*)?$/, (route) => route.abort());
      await page.goto('/');
      await expect(page.locator('[data-home-section-bound]')).toHaveCount(0);
      expect(await shellScale(page)).toEqual(final);
    });
  }

  test('chegada por View Transition: escala posta no swap, antes do init da Home', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 657 });
    await page.goto('/about');
    await settlePage(page);
    await page.evaluate(() => {
      const state = window as Window & { __homeAtSwap?: { scale: string | null; init: boolean } };
      document.addEventListener('astro:after-swap', () => {
        const shell = document.querySelector<HTMLElement>('[data-home-sections]');
        state.__homeAtSwap = {
          scale: shell?.dataset.homeScale ?? null,
          init: document.querySelector('[data-home-section-bound]') !== null,
        };
      });
      const link = document.createElement('a');
      link.href = '/';
      link.id = 'e2e-go-home';
      link.textContent = 'Home';
      document.body.append(link);
    });
    await page.locator('#e2e-go-home').click();
    await settleHome(page);

    const atSwap = await page.evaluate(
      () => (window as Window & { __homeAtSwap?: unknown }).__homeAtSwap
    );
    const final = await shellScale(page);
    expect(Number(final.scale)).toBeLessThan(1);
    expect(atSwap).toEqual({ scale: final.scale, init: false });
  });
});

test.describe('Escala antes da primeira pintura no celular (#332)', () => {
  test.use({ hasTouch: true, isMobile: true });
  test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

  test('carga direta em 393×727: o HTML já chega escalado', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.setViewportSize({ width: 393, height: 727 });
    await page.goto('/en');
    await settleHome(page);
    const final = await shellScale(page);
    expect(Number(final.scale)).toBeLessThan(1);

    await page.route(/\/_astro\/.*\.js(\?.*)?$/, (route) => route.abort());
    await page.goto('/en');
    await expect(page.locator('[data-home-section-bound]')).toHaveCount(0);
    expect(await shellScale(page)).toEqual(final);
  });
});

test.describe('Peças da colagem fora do stage (#332)', () => {
  test('a peça arrastada para cima do stage encolhe a Home até ela caber', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);
    const shell = page.locator('[data-home-sections]');
    await expect(shell).toHaveAttribute('data-home-scale', String(HOME_FIT_FACTOR));

    const piece = page.locator('[data-collage-editor-item="chaveiro"]');
    const stage = page.locator('[data-home-section="stage"]');
    await page.locator('[data-collage-inspector="chaveiro"] [data-collage-edit-toggle]').click();
    await expect(piece).toHaveAttribute('data-collage-editing', 'true');

    // Leva o topo da peça para 200 px de tela acima do topo do stage.
    const before = await piece.boundingBox();
    const stageBox = await stage.boundingBox();
    if (!before || !stageBox) {
      throw new Error('sem caixa da peça ou do stage');
    }
    const dy = stageBox.y - 200 - before.y;
    const handle = page.locator('[data-collage-inspector="chaveiro"] [data-collage-drag-handle]');
    const h = await handle.boundingBox();
    if (!h) {
      throw new Error('sem alça de arrasto');
    }
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + dy / 2);
    await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2 + dy);
    await page.mouse.up();

    await expect
      .poll(async () => Number(await shell.getAttribute('data-home-scale')))
      .toBeLessThan(HOME_FIT_FACTOR);
    const after = await piece.boundingBox();
    expect(after?.y ?? -1).toBeGreaterThanOrEqual(0);
  });

  test('a peça aumentada no inspetor encolhe a Home até ela caber', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);
    const shell = page.locator('[data-home-sections]');
    await expect(shell).toHaveAttribute('data-home-scale', String(HOME_FIT_FACTOR));

    const inspector = page.locator('[data-collage-inspector="chaveiro"]');
    await inspector.locator('[data-collage-edit-toggle]').click();
    // A escala da peça fica no visual, não na caixa da peça: só ele cresce, e a conta a lê dele.
    const input = page.locator(
      '[data-collage-editor-item="chaveiro"] [data-collage-scale-input], [data-collage-inspector="chaveiro"] [data-collage-scale-input]'
    );
    await input.first().fill('6');
    await input.first().press('Enter');

    await expect
      .poll(async () => Number(await shell.getAttribute('data-home-scale')))
      .toBeLessThan(HOME_FIT_FACTOR);
    const visual = await page
      .locator('[data-collage-editor-item="chaveiro"] .collage-editable__visual')
      .evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(visual.top).toBeGreaterThanOrEqual(-1);
    expect(visual.bottom).toBeLessThanOrEqual(1081);
    expect(visual.left).toBeGreaterThanOrEqual(-1);
    expect(visual.right).toBeLessThanOrEqual(1921);
  });
});
