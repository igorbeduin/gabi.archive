import type { Page } from '@playwright/test';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #776 — a caixinha do e-mail da `/contato` é a "opção C inclinada, embaixo" que o dono escolheu na
 * conferência do beta (2026-12-08): uma linha só, com o endereço e um botão de ícone de copiar em
 * pixels, girada no mesmo ângulo do link "Email" (`RISING_ROTATION`, −7,5°) em volta do centro da
 * estrela, logo abaixo do link e com a borda esquerda no começo do texto "Email". No celular, a
 * caixa não passa da borda direita da lista. O botão visível é menor que 44 px, e a área de toque
 * invisível tem 44 × 44 px sem impedir a seleção do endereço. O ícone usa `geometricPrecision`,
 * para não sair serrilhado na caixa girada.
 *
 * As medidas do desktop são em px do quadro de 1920 × 1080, na escala da página (`--u`, lida do
 * título, que tem 129,7 px do quadro).
 */

const ADDRESS = 'gabi@example.com';
const COPY_ICON_PATH =
  'M2 0h5v1h-5zM6 1h1v4h-1zM2 1h1v1h-1zM4 4h2v1h-2zM0 2h5v1h-5zM0 3h1v4h-1zM4 3h1v4h-1zM1 6h3v1h-3z';

const CASES = [
  {
    name: 'desktop',
    viewport: { width: 1920, height: 1080 },
    // Px do quadro: multiplicados pelo `--u` da página.
    frame: true,
    font: 18,
    padding: { block: 6, inline: 10 },
    button: 28,
  },
  {
    name: 'celular',
    viewport: { width: 375, height: 812 },
    frame: false,
    font: 14,
    padding: { block: 5, inline: 8 },
    button: 24,
  },
] as const;

const trigger = (page: Page) => page.locator('[data-contact-link="email"]');
const box = (page: Page) => page.locator('[data-contact-email-box]');
const copyButton = (page: Page) => box(page).locator('[data-contact-email-copy]');

/** Um px do quadro na página: o título tem 129,7 px do quadro (`figma-u(129.7)`). */
const frameUnit = (page: Page) =>
  page
    .locator('.contato-card__title')
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize) / 129.7);

/**
 * A geometria da caixinha no plano do link: tudo medido a partir do centro da estrela e desfeito o
 * giro do link, como se nada estivesse girado. O giro de cada elemento é a soma dos giros dele e dos
 * ancestrais; o retângulo de cada um sai do centro da caixa que o contém (o giro não o move) e do
 * tamanho sem giro (`offsetWidth`/`offsetHeight`).
 */
const geometry = (page: Page) =>
  page.evaluate(() => {
    const summary = document.querySelector('[data-contact-link="email"]') as HTMLElement;
    const star = summary.querySelector('.contato-card__star') as SVGElement;
    const label = summary.querySelector('.contato-card__label') as HTMLElement;
    const boxEl = document.querySelector('[data-contact-email-box]') as HTMLElement;
    const list = document.querySelector('.contato-card__links') as HTMLElement;
    const angleOf = (el: Element) => {
      let total = 0;
      for (let node: Element | null = el; node; node = node.parentElement) {
        const transform = getComputedStyle(node).transform;
        if (transform && transform !== 'none') {
          const m = new DOMMatrix(transform);
          total += (Math.atan2(m.b, m.a) * 180) / Math.PI;
        }
      }
      return total;
    };
    const center = (el: Element) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const linkAngle = angleOf(summary);
    const boxAngle = angleOf(boxEl);
    const s = center(star);
    const rad = (-linkAngle * Math.PI) / 180;
    // Do viewport para o plano do link (origem no centro da estrela, sem o giro).
    const local = (p: { x: number; y: number }) => {
      const dx = p.x - s.x;
      const dy = p.y - s.y;
      return {
        x: dx * Math.cos(rad) - dy * Math.sin(rad),
        y: dx * Math.sin(rad) + dy * Math.cos(rad),
      };
    };
    const rectOf = (el: HTMLElement) => {
      const c = local(center(el));
      return {
        left: c.x - el.offsetWidth / 2,
        right: c.x + el.offsetWidth / 2,
        top: c.y - el.offsetHeight / 2,
        bottom: c.y + el.offsetHeight / 2,
      };
    };
    const labelRect = rectOf(label);
    return {
      linkAngle,
      boxAngle,
      linkEm: Number.parseFloat(getComputedStyle(summary).fontSize),
      textStart: labelRect.left + Number.parseFloat(getComputedStyle(label).paddingLeft),
      link: rectOf(summary),
      box: rectOf(boxEl),
      // A caixa girada e a lista, na tela.
      screen: {
        left: boxEl.getBoundingClientRect().left,
        right: boxEl.getBoundingClientRect().right,
        listLeft: list.getBoundingClientRect().left,
        listRight: list.getBoundingClientRect().right,
      },
      pushed: boxEl.style.getPropertyValue('--email-box-push') !== '',
    };
  });

/** A página não rola para o lado: nem o documento nem o card. */
const noSideScroll = (page: Page) =>
  page.evaluate(() => {
    const doc = document.scrollingElement as HTMLElement;
    const card = document.querySelector('.contato-card') as HTMLElement;
    window.scrollBy(200, 0);
    card.scrollBy(200, 0);
    const result = {
      docOverflow: doc.scrollWidth - doc.clientWidth,
      scrollX: window.scrollX,
      cardScrollLeft: card.scrollLeft,
    };
    window.scrollTo(0, window.scrollY);
    card.scrollLeft = 0;
    return result;
  });

const nextFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );

/**
 * A área de toque do botão de copiar tem pelo menos 44 × 44 px e acerta o botão nos quatro cantos
 * (medidos no plano girado da caixa, 2 px para dentro), mas não chega ao endereço: a borda direita
 * dele e a última letra continuam sendo o endereço, e dá para selecioná-lo inteiro com o mouse.
 */
async function checkHitArea(page: Page) {
  await trigger(page).click();
  await expect(copyButton(page)).toBeVisible();
  await nextFrames(page);
  const hits = await copyButton(page).evaluate((node) => {
    const el = node as HTMLElement;
    const boxEl = el.closest('[data-contact-email-box]') as HTMLElement;
    const address = boxEl.querySelector('[data-contact-email-address]') as HTMLElement;
    const m = new DOMMatrix(getComputedStyle(boxEl).transform);
    const a = Math.atan2(m.b, m.a);
    // Do plano da caixa (a partir do centro de `ref`) para a tela.
    const toScreen = (ref: HTMLElement, dx: number, dy: number) => {
      const r = ref.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      return {
        x: cx + dx * Math.cos(a) - dy * Math.sin(a),
        y: cy + dx * Math.sin(a) + dy * Math.cos(a),
      };
    };
    const after = getComputedStyle(el, '::after');
    // O `::after` é absoluto na caixa de padding do botão (dentro da borda de 1 px).
    const border = Number.parseFloat(getComputedStyle(el).borderLeftWidth);
    const left = Number.parseFloat(after.left) + border - el.offsetWidth / 2;
    const width = Number.parseFloat(after.width);
    const height = Number.parseFloat(after.height);
    const inset = 2;
    const corners = [
      [left + inset, -height / 2 + inset],
      [left + width - inset, -height / 2 + inset],
      [left + inset, height / 2 - inset],
      [left + width - inset, height / 2 - inset],
    ].map(([dx, dy]) => {
      const p = toScreen(el, dx, dy);
      const hit = document.elementFromPoint(p.x, p.y);
      return hit === el || el.contains(hit);
    });
    const edge = toScreen(address, address.offsetWidth / 2 - 1, 0);
    return {
      corners,
      width,
      height,
      addressEdge: document.elementFromPoint(edge.x, edge.y) === address,
    };
  });
  expect(hits.width, 'largura da área de toque').toBeGreaterThanOrEqual(44);
  expect(hits.height, 'altura da área de toque').toBeGreaterThanOrEqual(44);
  expect(hits.corners, 'os quatro cantos da área acertam o botão').toEqual([
    true,
    true,
    true,
    true,
  ]);
  expect(hits.addressEdge, 'a borda direita do endereço não fica sob a área').toBe(true);

  // O endereço continua selecionável com o mouse, do começo ao fim.
  const ends = await box(page)
    .locator('[data-contact-email-address]')
    .evaluate((el) => {
      const text = el.firstChild as Text;
      const first = document.createRange();
      first.setStart(text, 0);
      first.setEnd(text, 1);
      const fr = first.getBoundingClientRect();
      const last = document.createRange();
      last.setStart(text, text.length - 1);
      last.setEnd(text, text.length);
      const lr = last.getBoundingClientRect();
      const hitEnd = document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2);
      return {
        start: { x: fr.left + 1, y: fr.top + fr.height / 2 },
        end: { x: lr.right - 1, y: lr.top + lr.height / 2 },
        endIsAddress: hitEnd === el,
      };
    });
  expect(ends.endIsAddress, 'a última letra não fica sob a área de toque').toBe(true);
  await page.mouse.move(ends.start.x, ends.start.y);
  await page.mouse.down();
  await page.mouse.move(ends.end.x, ends.end.y, { steps: 8 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString().trim())).toBe(ADDRESS);
}

/**
 * Pelo teclado, o anel de foco do botão de copiar (contorno e afastamento) fica dentro da caixa rosa,
 * com pelo menos 1 px de rosa até a borda: medido no plano dela, sem o giro.
 */
async function checkFocusRing(page: Page) {
  await trigger(page).focus();
  await page.keyboard.press('Enter');
  await expect(box(page)).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(copyButton(page)).toBeFocused();
  const ring = await copyButton(page).evaluate((node) => {
    const el = node as HTMLElement;
    const boxEl = el.closest('[data-contact-email-box]') as HTMLElement;
    const s = getComputedStyle(el);
    return {
      focusVisible: el.matches(':focus-visible'),
      style: s.outlineStyle,
      reach: Number.parseFloat(s.outlineWidth) + Number.parseFloat(s.outlineOffset),
      top: el.offsetTop,
      bottom: boxEl.clientHeight - (el.offsetTop + el.offsetHeight),
      right: boxEl.clientWidth - (el.offsetLeft + el.offsetWidth),
    };
  });
  expect(ring.focusVisible).toBe(true);
  expect(ring.style).not.toBe('none');
  // Com pelo menos 1 px de rosa entre o anel e a borda da caixa.
  expect(ring.reach, 'o anel não sai por cima').toBeLessThanOrEqual(ring.top - 1 + 0.01);
  expect(ring.reach, 'o anel não sai por baixo').toBeLessThanOrEqual(ring.bottom - 1 + 0.01);
  expect(ring.reach, 'o anel não sai pela direita').toBeLessThanOrEqual(ring.right - 1 + 0.01);
}

test.describe('/contato: a caixinha do e-mail inclinada, numa linha (#776)', () => {
  for (const c of CASES) {
    test.describe(`${c.name} ${c.viewport.width} × ${c.viewport.height}`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(c.viewport);
        await page.goto('/contato');
        await settlePage(page);
      });

      test('uma linha, com as medidas da issue', async ({ page }) => {
        await trigger(page).click();
        await expect(box(page)).toBeVisible();
        const u = c.frame ? await frameUnit(page) : 1;
        const m = await box(page).evaluate((el) => {
          const address = el.querySelector('[data-contact-email-address]') as HTMLElement;
          const copy = el.querySelector('[data-contact-email-copy]') as HTMLElement;
          const s = getComputedStyle(el);
          const b = getComputedStyle(copy);
          return {
            whiteSpace: s.whiteSpace,
            paddingTop: Number.parseFloat(s.paddingTop),
            paddingBottom: Number.parseFloat(s.paddingBottom),
            paddingLeft: Number.parseFloat(s.paddingLeft),
            paddingRight: Number.parseFloat(s.paddingRight),
            boxHeight: (el as HTMLElement).offsetHeight,
            addressFont: Number.parseFloat(getComputedStyle(address).fontSize),
            addressLines: address.getClientRects().length,
            addressHeight: address.offsetHeight,
            addressTop: address.offsetTop,
            copyTop: copy.offsetTop,
            copyWidth: copy.offsetWidth,
            copyHeight: copy.offsetHeight,
            copyMarginLeft: Number.parseFloat(b.marginLeft),
            copyBorder: Number.parseFloat(b.borderTopWidth),
            copyText: copy.textContent?.trim() ?? '',
          };
        });
        const near = (actual: number, expected: number, what: string) =>
          expect(
            Math.abs(actual - expected),
            `${what}: ${actual} contra ${expected}`
          ).toBeLessThanOrEqual(0.6);
        expect(m.whiteSpace).toBe('nowrap');
        near(m.addressFont, c.font * u, 'letra');
        near(m.paddingTop, c.padding.block * u, 'padding de cima');
        near(m.paddingBottom, c.padding.block * u, 'padding de baixo');
        near(m.paddingLeft, c.padding.inline * u, 'padding da esquerda');
        near(m.paddingRight, c.padding.inline * u, 'padding da direita');
        near(m.copyWidth, c.button * u, 'largura do botão');
        near(m.copyHeight, c.button * u, 'altura do botão');
        if (c.frame) {
          near(m.copyMarginLeft, 8 * u, 'margem do botão');
        }
        expect(m.copyBorder, 'borda do botão').toBe(1);
        // Uma linha só: endereço e botão lado a lado, e a caixa da altura de uma linha.
        expect(m.addressLines, 'endereço numa linha').toBe(1);
        expect(Math.abs(m.copyTop - m.addressTop), 'botão ao lado do endereço').toBeLessThan(
          m.copyHeight
        );
        expect(m.boxHeight, 'altura de uma linha').toBeLessThanOrEqual(
          m.paddingTop + m.paddingBottom + Math.max(m.addressHeight, m.copyHeight) + 1
        );
        // Botão de ícone, sem texto.
        expect(m.copyText).toBe('');
      });

      test('inclinada como o link, logo abaixo dele e a partir do começo do texto', async ({
        page,
      }) => {
        await trigger(page).click();
        await expect(box(page)).toBeVisible();
        await nextFrames(page);
        const g = await geometry(page);
        expect(g.linkAngle, 'o link sobe −7,5°').toBeCloseTo(-7.5, 1);
        expect(g.boxAngle, 'a caixa gira como o link').toBeCloseTo(g.linkAngle, 1);
        // Logo abaixo do link, a uns 0,2em.
        const gap = g.box.top - g.link.bottom;
        expect(gap, `vão de ${gap} px`).toBeGreaterThanOrEqual(0.2 * g.linkEm - 1.5);
        expect(gap, `vão de ${gap} px`).toBeLessThanOrEqual(0.2 * g.linkEm + 1.5);
        if (c.frame) {
          expect(Math.abs(g.box.left - g.textStart), 'começa no texto "Email"').toBeLessThanOrEqual(
            1.5
          );
        } else {
          // No celular, a mesma regra, mas a caixa girada, medida na tela, fica dentro da lista;
          // só se passaria dela é que sai do começo do texto (empurrada para a esquerda).
          expect(g.screen.right, 'não passa da lista à direita').toBeLessThanOrEqual(
            g.screen.listRight + 1
          );
          expect(g.screen.left, 'não passa da lista à esquerda').toBeGreaterThanOrEqual(
            g.screen.listLeft - 1
          );
          if (!g.pushed) {
            expect(
              Math.abs(g.box.left - g.textStart),
              'começa no texto "Email"'
            ).toBeLessThanOrEqual(1.5);
          }
        }
      });

      test('a página não rola para o lado, nem com "Copiado!"', async ({
        page,
        context,
        browserName,
      }) => {
        test.skip(browserName !== 'chromium', 'clipboard só no Chromium');
        await context.grantPermissions(['clipboard-read', 'clipboard-write']);
        await trigger(page).click();
        await expect(box(page)).toBeVisible();
        expect(await noSideScroll(page)).toEqual({ docOverflow: 0, scrollX: 0, cardScrollLeft: 0 });
        await copyButton(page).click();
        await expect(box(page).getByRole('status')).toHaveText('Copiado!');
        await nextFrames(page);
        expect(await noSideScroll(page)).toEqual({ docOverflow: 0, scrollX: 0, cardScrollLeft: 0 });
        const rect = await box(page).evaluate(
          (el) => el.getBoundingClientRect().toJSON() as DOMRect
        );
        expect(rect.left).toBeGreaterThanOrEqual(0);
        expect(rect.right).toBeLessThanOrEqual(c.viewport.width);
        // O "Copiado!" a 0,8em da letra do endereço, ao lado.
        const sizes = await box(page).evaluate((el) => ({
          address: Number.parseFloat(
            getComputedStyle(el.querySelector('[data-contact-email-address]') as Element).fontSize
          ),
          status: Number.parseFloat(
            getComputedStyle(el.querySelector('[data-contact-email-status]') as Element).fontSize
          ),
          lines: (el.querySelector('[data-contact-email-address]') as HTMLElement).getClientRects()
            .length,
        }));
        expect(sizes.status).toBeCloseTo(0.8 * sizes.address, 0);
        expect(sizes.lines).toBe(1);
        expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(ADDRESS);
      });

      test('ícone de copiar 7 × 7 em geometricPrecision, com nome e título', async ({ page }) => {
        await trigger(page).click();
        await expect(copyButton(page)).toHaveAttribute('aria-label', 'Copiar e-mail');
        await expect(copyButton(page)).toHaveAttribute('title', 'Copiar e-mail');
        await expect(box(page).getByRole('button', { name: 'Copiar e-mail' })).toBeVisible();
        const icon = copyButton(page).locator('svg');
        await expect(icon).toHaveAttribute('viewBox', '0 0 7 7');
        await expect(icon.locator('path')).toHaveAttribute('d', COPY_ICON_PATH);
        const u = c.frame ? await frameUnit(page) : 1;
        const icn = await icon.evaluate((el) => ({
          rendering: getComputedStyle(el).shapeRendering,
          hidden: el.getAttribute('aria-hidden'),
          width: (el as SVGGraphicsElement).getBoundingClientRect().width,
        }));
        // O Chrome devolve o valor calculado em minúsculas.
        expect(icn.rendering.toLowerCase()).toBe('geometricprecision');
        expect(icn.hidden).toBe('true');
        // 14 px girado −7,5°: a caixa que o contém tem 14 (cos 7,5° + sen 7,5°) px.
        const tilt = (7.5 * Math.PI) / 180;
        expect(icn.width).toBeCloseTo(14 * u * (Math.cos(tilt) + Math.sin(tilt)), 0);
      });

      test('teclado: Enter e Espaço abrem, Tab chega ao botão com foco visível, Esc fecha', async ({
        page,
      }) => {
        await trigger(page).focus();
        await page.keyboard.press('Enter');
        await expect(box(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(box(page)).toBeHidden();
        await expect(trigger(page)).toBeFocused();
        await page.keyboard.press('Space');
        await expect(box(page)).toBeVisible();
        await page.keyboard.press('Tab');
        await expect(copyButton(page)).toBeFocused();
        const ring = await copyButton(page).evaluate((el) => {
          const s = getComputedStyle(el);
          return {
            focusVisible: el.matches(':focus-visible'),
            style: s.outlineStyle,
            width: Number.parseFloat(s.outlineWidth),
          };
        });
        expect(ring.focusVisible).toBe(true);
        expect(ring.style).not.toBe('none');
        expect(ring.width).toBeGreaterThanOrEqual(2);
        await page.keyboard.press('Escape');
        await expect(box(page)).toBeHidden();
        await expect(trigger(page)).toBeFocused();
      });
    });
  }
});

/**
 * #776 — a área de toque e o anel de foco nas larguras da issue e no quadro pequeno (1280 × 720,
 * 1024 × 768), onde as medidas encolhem com a escala da página: a área continua com 44 px sem
 * cobrir o endereço, e o anel de foco fica dentro da caixa.
 */
test.describe('/contato: área de toque e foco da caixinha do e-mail, até o quadro pequeno (#776)', () => {
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
    ...CASES.map((c) => c.viewport),
  ]) {
    test.describe(`${viewport.width} × ${viewport.height}`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.goto('/contato');
        await settlePage(page);
      });

      test('área de toque de 44 px sem cobrir o endereço', async ({ page }) => {
        await checkHitArea(page);
      });

      test('anel de foco dentro da caixa', async ({ page }) => {
        await checkFocusRing(page);
      });
    });
  }
});

/**
 * #776 — sem JavaScript o `<details>` abre sozinho e mostra o endereço, mas não há quem copie: o
 * botão fica escondido (`hidden`), e não aparece morto.
 */
test.describe('/contato sem JavaScript: o endereço sem o botão de copiar (#776)', () => {
  test.use({ javaScriptEnabled: false });

  for (const c of CASES) {
    test(`${c.viewport.width} × ${c.viewport.height}`, async ({ page }) => {
      await page.setViewportSize(c.viewport);
      await page.goto('/contato');
      await trigger(page).click();
      await expect(box(page)).toBeVisible();
      await expect(box(page).locator('[data-contact-email-address]')).toHaveText(ADDRESS);
      await expect(copyButton(page)).toBeHidden();
    });
  }
});
