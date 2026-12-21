import { expect, type Page, test } from './fixtures/test';

/**
 * Lightbox do Acervo no centro da tela (#449): a principal cabe inteira em ~960 × 820, a caixa
 * rosa de cantos retos sai do canto superior direito da coluna e o conjunto fica centralizado.
 * No desktop o "x" fica no canto superior direito da caixa rosa (#480) e, com descrição longa, só
 * ela rola, abaixo do "x" (#483); abaixo de `$bp-desktop`, no canto superior direito da imagem.
 * Dados do fixture: `aleste-cartazinbloom` tem duas auxiliares (a coluna rola); a peça sem
 * `data-archive-images` não tem (a coluna não rola e a caixa encosta na imagem).
 */

const WITH_EXTRA = '[data-archive-set] [data-archive-src$="/archive/aleste-cartazinbloom"]';
const WITHOUT_EXTRA = '[data-archive-set] [data-archive-item]:not([data-archive-images])';

type Rect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
};

async function measure(page: Page, selector: string) {
  const item = page.locator(selector).first();
  await item.focus();
  await page.keyboard.press('Enter');
  const dialog = page.locator('[data-archive-lightbox]');
  await expect(dialog).toHaveJSProperty('open', true);
  const main = dialog.locator('[data-archive-lightbox-img]');
  await expect(main).toBeVisible();
  // Mede depois da carga: o fixture serve um PNG quadrado, que muda a altura da peça.
  await expect
    .poll(() => main.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0))
    .toBe(true);
  return page.evaluate(() => {
    const rect = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect().toJSON() as Rect;
    const column = document.querySelector<HTMLElement>('[data-archive-lightbox-images]');
    const caption = document.querySelector<HTMLElement>('[data-archive-lightbox-caption]');
    // Retângulos das linhas de texto (não da caixa do elemento) de cada parte da caixa rosa.
    const lines = (selector: string) => {
      const el = document.querySelector(selector);
      if (!el || (el as HTMLElement).hidden) {
        return [];
      }
      const range = document.createRange();
      range.selectNodeContents(el);
      return [...range.getClientRects()].map((r) => r.toJSON() as Rect);
    };
    return {
      img: rect('[data-archive-lightbox-img]'),
      column: rect('[data-archive-lightbox-images]'),
      caption: rect('[data-archive-lightbox-caption]'),
      close: rect('[data-archive-lightbox-close]'),
      text: [
        ...lines('[data-archive-lightbox-date]'),
        ...lines('[data-archive-lightbox-title]'),
        ...lines('[data-archive-lightbox-description]'),
      ],
      scrolls: column ? column.scrollHeight > column.clientHeight : false,
      radius: caption ? getComputedStyle(caption).borderRadius : '',
      widths: [...document.querySelectorAll('[data-archive-lightbox-images] img')].map(
        (img) => img.getBoundingClientRect().width
      ),
    };
  });
}

type Measure = Awaited<ReturnType<typeof measure>>;

/** Nenhuma linha de data, título ou descrição passa por baixo do "x" (#480). */
function expectTextClearOfClose(m: Measure) {
  expect(m.text.length).toBeGreaterThan(0);
  for (const line of m.text) {
    const overlaps =
      line.left < m.close.right &&
      line.right > m.close.left &&
      line.top < m.close.bottom &&
      line.bottom > m.close.top;
    expect(overlaps).toBe(false);
  }
}

/**
 * A área que rola na caixa rosa e as linhas de texto que aparecem, cada uma cortada pelos
 * elementos que rolam entre ela e a caixa (inclusive): uma linha rolada para fora não conta.
 */
function captionScroll(page: Page) {
  return page.evaluate(() => {
    const caption = document.querySelector<HTMLElement>('[data-archive-lightbox-caption]');
    if (!caption) {
      throw new Error('sem caixa rosa');
    }
    const clips = (el: Element) => {
      const out: Element[] = [];
      for (let node: Element | null = el; node; node = node.parentElement) {
        if (getComputedStyle(node).overflowY !== 'visible') {
          out.push(node);
        }
        if (node === caption) {
          break;
        }
      }
      return out;
    };
    // Caixa de padding, sem a barra: o que fica à mostra de quem rola.
    const inner = (el: Element) => {
      const r = el.getBoundingClientRect();
      const left = r.left + el.clientLeft;
      const top = r.top + el.clientTop;
      return { left, top, right: left + el.clientWidth, bottom: top + el.clientHeight };
    };
    const scrollers = [caption, ...caption.querySelectorAll<HTMLElement>('*')].filter(
      (el) => clips(el)[0] === el && el.scrollHeight > el.clientHeight
    );
    // A parte de cada linha que sobra depois dos cortes (vazia se rolou para fora).
    const cut = (line: DOMRect, el: Element) =>
      clips(el)
        .map(inner)
        .reduce(
          (box, clip) => ({
            left: Math.max(box.left, clip.left),
            top: Math.max(box.top, clip.top),
            right: Math.min(box.right, clip.right),
            bottom: Math.min(box.bottom, clip.bottom),
          }),
          { left: line.left, top: line.top, right: line.right, bottom: line.bottom }
        );
    const visible = ['date', 'title', 'description']
      .map((name) => document.querySelector<HTMLElement>(`[data-archive-lightbox-${name}]`))
      .filter((el): el is HTMLElement => el !== null && !el.hidden)
      .flatMap((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return [...range.getClientRects()].map((line) => cut(line, el));
      })
      .filter((box) => box.right > box.left && box.bottom > box.top);
    return {
      scrollers: scrollers.map((el) => ({
        rect: el.getBoundingClientRect().toJSON() as Rect,
        scrollTop: el.scrollTop,
        max: el.scrollHeight - el.clientHeight,
      })),
      visible,
    };
  });
}

/**
 * No topo ou no fim da rolagem (#483): há o que rolar, cada área que rola (com a barra dela)
 * começa abaixo do "x", e nenhuma linha à mostra fica sob o quadrado dele.
 */
function expectScrollClearOfClose(
  state: Awaited<ReturnType<typeof captionScroll>>,
  close: Rect,
  to: 'start' | 'end'
) {
  expect(state.scrollers.length).toBeGreaterThan(0);
  for (const scroller of state.scrollers) {
    expect(scroller.rect.top).toBeGreaterThanOrEqual(close.bottom);
    // Quem rola tem `max` de pelo menos 1 px: no fim, `scrollTop` passou de 0.
    expect(Math.abs(scroller.scrollTop - (to === 'end' ? scroller.max : 0))).toBeLessThanOrEqual(1);
  }
  expect(state.visible.length).toBeGreaterThan(3);
  for (const line of state.visible) {
    const overlaps =
      line.left < close.right &&
      line.right > close.left &&
      line.top < close.bottom &&
      line.bottom > close.top;
    expect(overlaps, `${to}: linha em ${JSON.stringify(line)}`).toBe(false);
  }
}

/** Leva ao topo ou ao fim cada área que rola na caixa rosa. */
async function scrollCaption(page: Page, to: 'start' | 'end') {
  await page.evaluate((to) => {
    const caption = document.querySelector('[data-archive-lightbox-caption]');
    for (const el of [caption, ...(caption?.querySelectorAll('*') ?? [])]) {
      if (el && el.scrollHeight > el.clientHeight) {
        el.scrollTop = to === 'end' ? el.scrollHeight : 0;
      }
    }
  }, to);
}

/** Troca textos da peça com auxiliares antes de abrir, como se viessem do banco. */
async function setPieceText(page: Page, data: Record<string, string>) {
  const found = await page.evaluate(
    ({ selector, data }) => {
      const item = document.querySelector<HTMLElement>(selector);
      if (!item) {
        return false;
      }
      Object.assign(item.dataset, data);
      return true;
    },
    { selector: WITH_EXTRA, data }
  );
  expect(found).toBe(true);
}

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
]) {
  test.describe(`Lightbox no centro em ${viewport.width} × ${viewport.height} (#449)`, () => {
    test.use({ viewport });

    for (const [name, selector, scrolls] of [
      ['com auxiliares (rola)', WITH_EXTRA, true],
      ['sem auxiliares', WITHOUT_EXTRA, false],
    ] as const) {
      test(`peça ${name}`, async ({ page }) => {
        await page.goto('/archive');
        const m = await measure(page, selector);

        // A principal aparece inteira, no máximo ~960 × 820 e dentro da tela.
        expect(m.img.width).toBeLessThanOrEqual(961);
        expect(m.img.height).toBeLessThanOrEqual(Math.min(0.8 * viewport.height, 820) + 1);
        expect(m.img.top).toBeGreaterThanOrEqual(0);
        expect(m.img.bottom).toBeLessThanOrEqual(viewport.height);
        expect(m.scrolls).toBe(scrolls);
        // As auxiliares (criadas pelo script) têm a largura da principal, sem corte.
        for (const width of m.widths) {
          expect(Math.abs(width - m.img.width)).toBeLessThanOrEqual(1);
        }

        // "x" no canto superior direito da caixa rosa (#480), sem cobrir texto dela.
        expect(Math.abs(m.close.right - m.caption.right)).toBeLessThanOrEqual(1);
        expect(Math.abs(m.close.top - m.caption.top)).toBeLessThanOrEqual(1);
        expectTextClearOfClose(m);

        // Caixa reta, colada na coluna (na imagem quando não rola) e no topo dela.
        expect(m.radius).toBe('0px');
        expect(Math.abs(m.caption.top - m.img.top)).toBeLessThanOrEqual(1);
        expect(Math.abs(m.caption.left - m.column.right)).toBeLessThanOrEqual(1);
        if (!scrolls) {
          expect(Math.abs(m.caption.left - m.img.right)).toBeLessThanOrEqual(1);
        }

        // O conjunto coluna + caixa fica centralizado na tela.
        const left = m.column.left;
        const right = m.caption.right;
        const top = Math.min(m.column.top, m.caption.top);
        const bottom = Math.max(m.column.bottom, m.caption.bottom);
        expect(Math.abs((left + right) / 2 - viewport.width / 2)).toBeLessThanOrEqual(2);
        expect(Math.abs((top + bottom) / 2 - viewport.height / 2)).toBeLessThanOrEqual(2);
      });
    }
  });
}

test.describe('"x" na caixa rosa no desktop (#480)', () => {
  test.use({ viewport: { width: 1366, height: 768 } });

  test('título e descrição longos quebram antes do "x"', async ({ page }) => {
    await page.goto('/archive');
    await setPieceText(page, {
      archiveTitle: 'ALESTE cartazinbloom com um título muito longo '.repeat(3),
      archiveDescription: 'Descrição longa da peça, '.repeat(30),
    });
    const m = await measure(page, WITH_EXTRA);
    expect(Math.abs(m.close.right - m.caption.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.close.top - m.caption.top)).toBeLessThanOrEqual(1);
    // O título quebra em mais de uma linha, e nenhuma linha passa por baixo do "x".
    expect(m.text.length).toBeGreaterThan(3);
    expectTextClearOfClose(m);
  });

  test('a descrição rola e o "x" fica no canto, visível e com foco', async ({ page }, testInfo) => {
    await page.goto('/archive');
    await setPieceText(page, { archiveDescription: 'Descrição longa da peça.\n'.repeat(80) });
    await measure(page, WITH_EXTRA);
    const dialog = page.locator('[data-archive-lightbox]');
    const caption = dialog.locator('[data-archive-lightbox-caption]');
    const description = dialog.locator('[data-archive-lightbox-description]');
    const close = dialog.locator('[data-archive-lightbox-close]');
    // Aberto pelo teclado: o foco visível está no "x".
    await expect(close).toBeFocused();
    await expect(close).toHaveCSS('outline-style', 'solid');

    // No desktop quem rola é a descrição (#483); a caixa não.
    const overflow = await description.evaluate((el) => el.scrollHeight - el.clientHeight);
    expect(overflow).toBeGreaterThan(0);
    await description.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    await expect.poll(() => description.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await caption.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);

    const [closeBox, captionBox] = await Promise.all([
      close.evaluate((el) => el.getBoundingClientRect().toJSON() as Rect),
      caption.evaluate((el) => el.getBoundingClientRect().toJSON() as Rect),
    ]);
    expect(Math.abs(closeBox.right - captionBox.right)).toBeLessThanOrEqual(1);
    expect(Math.abs(closeBox.top - captionBox.top)).toBeLessThanOrEqual(1);
    await expect(close).toBeInViewport();
    // É o "x" que está no topo daquele ponto, não o texto rolado.
    const onTop = await close.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && el.contains(hit);
    });
    expect(onTop).toBe(true);
    // O "x" escuro sobre o rosa da caixa.
    const glyph = close.locator('.archive-lightbox__close-glyph');
    await expect(glyph).toHaveCSS('color', 'rgb(26, 26, 26)');
    await expect(caption).toHaveCSS('background-color', 'rgb(255, 198, 247)');

    await testInfo.attach('x-na-caixa-rosa', {
      body: await page.screenshot({
        clip: {
          x: Math.max(0, captionBox.left - 8),
          y: Math.max(0, captionBox.top - 8),
          width: captionBox.width + 16,
          height: Math.min(200, captionBox.height + 16),
        },
      }),
      contentType: 'image/png',
    });

    await close.click();
    await expect(dialog).toHaveJSProperty('open', false);
  });

  test('a descrição que rola entra no Tab e rola com as setas; a que cabe, não (#483)', async ({
    page,
  }) => {
    await page.goto('/archive');
    await setPieceText(page, { archiveDescription: 'Descrição longa da peça.\n'.repeat(80) });
    await measure(page, WITH_EXTRA);
    const dialog = page.locator('[data-archive-lightbox]');
    const images = dialog.locator('[data-archive-lightbox-images]');
    const description = dialog.locator('[data-archive-lightbox-description]');
    const scrollTop = () => description.evaluate((el) => el.scrollTop);
    // Ao abrir, o foco segue no "x"; a descrição é uma região com nome, depois das imagens.
    await expect(dialog.locator('[data-archive-lightbox-close]')).toBeFocused();
    await expect(description).toHaveAttribute('role', 'region');
    await expect(description).toHaveAttribute('aria-label', 'Descrição da peça');
    await page.keyboard.press('Tab');
    await expect(images).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(description).toBeFocused();
    // Contorno por dentro: as margens negativas cortariam o de fora.
    await expect(description).toHaveCSS('outline-style', 'solid');
    await expect(description).toHaveCSS('outline-offset', '-2px');
    expect(await scrollTop()).toBe(0);
    await page.keyboard.press('ArrowDown');
    await expect.poll(scrollTop).toBeGreaterThan(0);

    // Reaberta, a descrição volta ao topo.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
    await measure(page, WITH_EXTRA);
    expect(await scrollTop()).toBe(0);

    // Uma descrição que cabe não rola nem entra no Tab.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
    await setPieceText(page, { archiveDescription: 'Descrição curta.' });
    await measure(page, WITH_EXTRA);
    await expect(description).toBeVisible();
    await expect(description).not.toHaveAttribute('tabindex');
    await expect(description).not.toHaveAttribute('role');
    await expect(description).not.toHaveAttribute('aria-label');
    await page.keyboard.press('Tab');
    await expect(images).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(description).not.toBeFocused();
  });
});

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
]) {
  test.describe(`Descrição longa em ${viewport.width} × ${viewport.height} (#483)`, () => {
    test.use({ viewport });

    // Sem data, só uma linha de título fica ao lado do "x": a menor folga acima da descrição.
    for (const [name, extra] of [
      ['com data', {}],
      ['só título, sem data', { archiveDate: '' }],
    ] as const) {
      test(`${name}: a área que rola começa abaixo do "x" e nenhuma linha passa sob ele`, async ({
        page,
      }) => {
        await page.goto('/archive');
        await setPieceText(page, {
          ...extra,
          archiveDescription: 'Descrição longa da peça.\n'.repeat(80),
        });
        const { close } = await measure(page, WITH_EXTRA);
        await expect(page.locator('[data-archive-lightbox-date]')).toBeVisible({
          visible: !('archiveDate' in extra),
        });

        for (const to of ['start', 'end'] as const) {
          await scrollCaption(page, to);
          expectScrollClearOfClose(await captionScroll(page), close, to);
        }
      });
    }
  });
}

for (const viewport of [
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 375, height: 667 },
]) {
  test.describe(`Lightbox mobile alinhado com legenda no topo em ${viewport.width} × ${viewport.height} (#890)`, () => {
    test.use({ viewport });

    test('faixa rosa no topo com "x" no canto, barra alinhada e margens simétricas', async ({
      page,
    }) => {
      await page.goto('/archive');
      const m = await measure(page, WITH_EXTRA);
      // Caixa rosa no topo, acima da coluna de imagens, e "x" no canto superior direito dela.
      expect(m.caption.bottom).toBeLessThanOrEqual(m.column.top + 1);
      expect(Math.abs(m.close.right - m.caption.right)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.close.top - m.caption.top)).toBeLessThanOrEqual(1);
      expectTextClearOfClose(m);
      // Coluna de imagens (com barra rosa por dentro) alinhada à largura exata da legenda.
      expect(Math.abs(m.column.left - m.caption.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.column.right - m.caption.right)).toBeLessThanOrEqual(1);
      // Margens horizontais simétricas na viewport.
      const leftMargin = m.column.left;
      const rightMargin = viewport.width - m.column.right;
      expect(Math.abs(leftMargin - rightMargin)).toBeLessThanOrEqual(2);
    });
  });
}
