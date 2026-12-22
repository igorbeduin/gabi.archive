import { openHomeMenu, settleHome, settlePage } from './fixtures/settle';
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
  height: number;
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
        height: r.height,
        hit: target != null && (target === el || el.contains(target)),
      };
    };
    const stage = document.querySelector('[data-home-section="stage"]');
    const hint = document.querySelector('[data-home-section="hint"]');
    const hintBody = document.querySelector('.home-nav-hint .text-composition__body');
    const links = [...document.querySelectorAll('.collage__nav a')];
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      scrollWidth: document.documentElement.scrollWidth,
      hintFontSize: hintBody ? Number.parseFloat(getComputedStyle(hintBody).fontSize) : 0,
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
        // Medido no estado "menu", depois de um gesto (#705).
        await openHomeMenu(page);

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

  test('em 1920×1080 a composição do Figma fica a 0,85 da tela, centrada (#769, #705)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);
    // Medido no estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);

    // O menu com folga (#705, decisão do dono): o quadro do Figma a 0,85 da tela, centrado. Na
    // #769 era a escala 1, sem transform, com a colagem colada no canto.
    const shell = page.locator('[data-home-sections]');
    await expect(shell).toHaveAttribute('data-home-scale', '0.85');
    expect(await shell.evaluate((el: HTMLElement) => el.style.transform)).toBe('scale(0.85)');
    // Quadro do Figma (#352): colagem 1920 × 866 no topo do quadro, a 0,85 em torno do centro.
    const box = await page
      .locator('[data-home-section="stage"]')
      .evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(box.width).toBeCloseTo(1920 * 0.85, 0);
    expect(box.height).toBeCloseTo(866 * 0.85, 0);
    expect(box.left).toBeCloseTo(960 - 960 * 0.85, 0);
    expect(box.top).toBeCloseTo(540 - 540 * 0.85, 0);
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
      test(`${path} em ${viewport.width}×${viewport.height}: menu inteiro e dica dentro da tela`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await settleHome(page);
        // Medido no estado "menu", depois de um gesto (#705).
        await openHomeMenu(page);

        const m = await measureHome(page);
        expect(m.scrollWidth).toBeLessThanOrEqual(m.viewport.w);
        expect(m.links.length).toBeGreaterThanOrEqual(6);
        for (const [i, link] of m.links.entries()) {
          expect(inside(link, m.viewport), JSON.stringify(link)).toBe(true);
          expect(link.hit, JSON.stringify(link)).toBe(true);
          // Layout retrato (#894, opção C): alvos >= 44 px, sem sobreposição vertical.
          expect(link.height, `link ${i} altura`).toBeGreaterThanOrEqual(44);
          if (i > 0) {
            expect(link.top, `link ${i} sobreposto ao anterior`).toBeGreaterThanOrEqual(
              m.links[i - 1].bottom - 0.5
            );
          }
        }

        // O botão de contato do canto, que podia cobrir a dica, saiu (#540); dica legível (#894).
        expect(m.hint).not.toBeNull();
        expect(m.hint && inside(m.hint, m.viewport)).toBe(true);
        expect(m.hintFontSize).toBeGreaterThanOrEqual(13);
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

/** A abertura (#705): estado e variáveis que o script inline e o `fitHome` escrevem. */
async function shellOpening(page: import('@playwright/test').Page) {
  return page.locator('[data-home-sections]').evaluate((el: HTMLElement) => ({
    state: el.dataset.homeState ?? null,
    scale: el.style.getPropertyValue('--home-opening-scale'),
    x: el.style.getPropertyValue('--home-opening-x'),
    y: el.style.getPropertyValue('--home-opening-y'),
  }));
}

/** Escala, variável `--home-scale` e transform do shell da Home no instante da leitura. */
async function shellScale(page: import('@playwright/test').Page) {
  return page.locator('[data-home-sections]').evaluate((el: HTMLElement) => ({
    scale: el.dataset.homeScale ?? null,
    variable: el.style.getPropertyValue('--home-scale'),
    transform: el.style.transform,
  }));
}

test.describe('Escala antes da primeira pintura (#332)', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
  });

  // Em 1920×1080 a escala do menu é 0,85 (#705; na #769 era 1): o script inline chega a ela também.
  for (const viewport of [
    { width: 1280, height: 657, scaled: true },
    { width: 1920, height: 1080, scaled: false },
  ]) {
    test(`carga direta em ${viewport.width}×${viewport.height}: o HTML já chega na escala final`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      await settleHome(page);
      const final = await shellScale(page);
      const opening = await shellOpening(page);
      expect(opening.state).toBe('opening');
      expect(Number(opening.scale)).toBeGreaterThan(0);
      if (viewport.scaled) {
        expect(Number(final.scale)).toBeLessThan(1);
      } else {
        // O quadro inteiro cabe em 1920×1080: fica só o fator do menu (#705).
        expect(final).toEqual({ scale: '0.85', variable: '0.85', transform: 'scale(0.85)' });
      }

      // Sem os módulos do Astro (o init da Home nem roda): o que sobra é o que o navegador pinta
      // antes deles. A escala tem de ser a mesma que o init chega.
      await page.route(/\/_astro\/.*\.js(\?.*)?$/, (route) => route.abort());
      await page.goto('/');
      await expect(page.locator('[data-home-section-bound]')).toHaveCount(0);
      expect(await shellScale(page)).toEqual(final);
      // A abertura do script inline é a mesma do init (#705): a conta de `homeOpeningFor`.
      expect(await shellOpening(page)).toEqual(opening);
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

  test('carga direta em 393×727: o HTML já chega com a escala retrato (#332, #894)', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '0');
    });
    await page.setViewportSize({ width: 393, height: 727 });
    await page.goto('/en');
    await settleHome(page);
    const readPortrait = () =>
      page.locator('[data-home-sections]').evaluate((el: HTMLElement) => ({
        scale: el.dataset.homeScale ?? null,
        variable: el.style.getPropertyValue('--home-scale'),
        portraitScale: el.style.getPropertyValue('--home-portrait-scale'),
        transform: el.style.transform,
      }));
    const final = await readPortrait();
    expect(final.scale).toBe('1');
    expect(Number(final.portraitScale)).toBeGreaterThan(0);
    expect(Number(final.portraitScale)).toBeLessThan(1);

    await page.route(/\/_astro\/.*\.js(\?.*)?$/, (route) => route.abort());
    await page.goto('/en');
    await expect(page.locator('[data-home-section-bound]')).toHaveCount(0);
    expect(await readPortrait()).toEqual(final);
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
    // Em 1920×1080 o quadro cabe: a escala é só o fator do menu (#705).
    await expect(shell).toHaveAttribute('data-home-scale', '0.85');

    const piece = page.locator('[data-collage-editor-item="chaveiro"]');
    const stage = page.locator('[data-home-section="stage"]');
    await page.locator('[data-collage-inspector="chaveiro"] [data-collage-edit-toggle]').click();
    await expect(piece).toHaveAttribute('data-collage-editing', 'true');

    // Leva a alça (alinhada ao topo da peça, no inspetor) a 10 px do topo da janela: o topo da
    // peça sai da janela, acima do stage, e o ponteiro fica dentro dela. Com o ponteiro fora da
    // janela, o Firefox do Playwright entrega o último pointermove com x 0 e não dispara o
    // pointerup, e o arraste nunca termina (#534); o navegador de verdade continua entregando
    // os dois ao alvo capturado.
    const stageBox = await stage.boundingBox();
    const handle = page.locator('[data-collage-inspector="chaveiro"] [data-collage-drag-handle]');
    const h = await handle.boundingBox();
    if (!stageBox || !h) {
      throw new Error('sem caixa do stage ou da alça de arrasto');
    }
    const x = h.x + h.width / 2;
    await page.mouse.move(x, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, (h.y + h.height / 2 + 10) / 2);
    await page.mouse.move(x, 10);
    const dragged = await piece.boundingBox();
    expect(dragged?.y ?? 0).toBeLessThan(0);
    expect(dragged?.y ?? 0).toBeLessThan(stageBox.y);
    await page.mouse.up();

    await expect
      .poll(async () => Number(await shell.getAttribute('data-home-scale')))
      .toBeLessThan(0.85);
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
    // Em 1920×1080 o quadro cabe: a escala é só o fator do menu (#705).
    await expect(shell).toHaveAttribute('data-home-scale', '0.85');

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
      .toBeLessThan(0.85);
    const visual = await page
      .locator('[data-collage-editor-item="chaveiro"] .collage-editable__visual')
      .evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(visual.top).toBeGreaterThanOrEqual(-1);
    expect(visual.bottom).toBeLessThanOrEqual(1081);
    expect(visual.left).toBeGreaterThanOrEqual(-1);
    expect(visual.right).toBeLessThanOrEqual(1921);
  });

  test('o retrato girado a 45° encolhe a Home até a caixa girada caber (#447)', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem('gabi-debug', '1');
    });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/');
    await settleHome(page);
    const shell = page.locator('[data-home-sections]');
    // O giro de 5,25° do quadro do Figma cabe na folga (`HOME_TURNED_SLACK`): a escala fica a do
    // menu, 0,85 (#705).
    await expect(shell).toHaveAttribute('data-home-scale', '0.85');

    const inspector = page.locator('[data-collage-inspector="main"]');
    await inspector.locator('[data-collage-edit-toggle]').click();
    // A 45°, o retrato de 869 px passa ~180 px de cada lado da caixa sem giro, muito além da
    // folga: o topo sairia da janela com a escala que só conta a caixa sem giro.
    const input = inspector.locator('[data-collage-rotation-input]');
    await input.fill('45');
    await input.press('Enter');

    await expect
      .poll(async () => Number(await shell.getAttribute('data-home-scale')))
      .toBeLessThan(0.85);
    const visual = await page
      .locator('[data-collage-editor-item="main"] .collage-editable__visual')
      .evaluate((el) => el.getBoundingClientRect().toJSON());
    expect(visual.top).toBeGreaterThanOrEqual(-1);
    expect(visual.bottom).toBeLessThanOrEqual(1081);
    expect(visual.left).toBeGreaterThanOrEqual(-1);
    expect(visual.right).toBeLessThanOrEqual(1921);

    // O script inline de `Home.astro` (primeira pintura) chega à mesma escala com a peça girada:
    // uma cópia dele, posta logo depois do shell sem escala, roda na hora e refaz a conta.
    const final = await shellScale(page);
    const inline = await shell.evaluate((el: HTMLElement) => {
      const script = el.nextElementSibling;
      if (!(script instanceof HTMLScriptElement)) {
        throw new Error('sem o script inline depois do shell');
      }
      delete el.dataset.homeScale;
      el.style.removeProperty('--home-scale');
      el.style.removeProperty('transform');
      const copy = document.createElement('script');
      copy.textContent = script.textContent;
      el.after(copy);
      return {
        scale: el.dataset.homeScale ?? null,
        variable: el.style.getPropertyValue('--home-scale'),
        transform: el.style.transform,
      };
    });
    expect(inline).toEqual(final);
  });
});
