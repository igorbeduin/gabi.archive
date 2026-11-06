import { expect, test } from './fixtures/test';

test.describe('Archive lightbox', () => {
  test('clicking an item opens modal with frame, wrapping caption, and closes via X / backdrop / Escape', async ({
    page,
  }) => {
    await page.goto('/archive');

    const item = page.locator('[data-archive-set] [data-archive-item]').first();
    await expect(item).toBeVisible();

    const expectedTitle = await item.getAttribute('data-archive-title');
    expect(expectedTitle).toBeTruthy();
    if (!expectedTitle) {
      throw new Error('missing data-archive-title');
    }

    // force: flor do menu pode interceptar o centro do primeiro item.
    await item.click({ force: true });

    const dialog = page.locator('[data-archive-lightbox]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveJSProperty('open', true);

    const img = dialog.locator('[data-archive-lightbox-img]');
    await expect(img).toBeVisible();
    await expect(img).toHaveAttribute('src', /\.(jpe?g|png)$/i);

    const caption = dialog.locator('[data-archive-lightbox-caption]');
    await expect(caption).toBeVisible();
    const captionBg = await caption.evaluate((el) => getComputedStyle(el).backgroundColor);
    // $color-bg-pink: #ffc6f8
    expect(captionBg).toMatch(/rgb\(\s*255,\s*198,\s*248\s*\)/);

    const title = dialog.locator('[data-archive-lightbox-title]');
    await expect(title).toHaveText(expectedTitle);
    const titleWrap = await title.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        whiteSpace: cs.whiteSpace,
        textOverflow: cs.textOverflow,
      };
    });
    expect(titleWrap.whiteSpace).not.toBe('nowrap');
    expect(titleWrap.textOverflow).not.toBe('ellipsis');

    const figure = dialog.locator('[data-archive-lightbox-figure]');
    const frameShadow = await figure.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(frameShadow).not.toBe('none');

    const close = dialog.locator('[data-archive-lightbox-close]');
    const closeImg = close.locator('img');
    await expect(closeImg).toBeVisible();
    await expect(closeImg).toHaveAttribute('src', /icon-close/);

    await close.click();
    await expect(dialog).toHaveJSProperty('open', false);

    await item.click({ force: true });
    await expect(dialog).toHaveJSProperty('open', true);
    // Clique no backdrop (o próprio <dialog>, fora do shell).
    await dialog.click({ position: { x: 4, y: 4 } });
    await expect(dialog).toHaveJSProperty('open', false);

    await item.click({ force: true });
    await expect(dialog).toHaveJSProperty('open', true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveJSProperty('open', false);
  });

  // #272: o X do lightbox esmaece no hover para mostrar que é um botão.
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`close X fades on hover and restores on leave (reduced motion: ${reducedMotion})`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion });
      await page.goto('/archive');
      await page.locator('[data-archive-set] [data-archive-item]').first().click({ force: true });

      const dialog = page.locator('[data-archive-lightbox]');
      await expect(dialog).toHaveJSProperty('open', true);
      const close = dialog.locator('[data-archive-lightbox-close]');
      const closeImg = close.locator('img');
      const opacity = () => closeImg.evaluate((el) => Number(getComputedStyle(el).opacity));
      const transition = await closeImg.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { property: cs.transitionProperty, duration: cs.transitionDuration };
      });
      if (reducedMotion === 'reduce') {
        // Sem transição animada: `none` ou a duração zerada pela regra global.
        expect(transition.property === 'none' || parseFloat(transition.duration) < 0.01).toBe(true);
      } else {
        expect(transition.property).toContain('opacity');
      }

      // Tira o mouse de cima do X antes de medir o estado normal.
      await page.mouse.move(4, 4);
      await expect.poll(opacity).toBe(1);

      // Sem hover de verdade (toque, ex.: Mobile Chrome), o X não muda.
      const canHover = await page.evaluate(() => matchMedia('(hover: hover)').matches);
      await close.hover();
      if (canHover) {
        await expect.poll(opacity).toBeLessThanOrEqual(0.6);
        await page.mouse.move(4, 4);
      }
      await expect.poll(opacity).toBe(1);

      // O hover não atrapalha o fechar pelo X.
      await close.click();
      await expect(dialog).toHaveJSProperty('open', false);
    });
  }

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`backdrop blurs without darkening (reduced motion: ${reducedMotion})`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion });
      await page.goto('/archive');
      await page.locator('[data-archive-set] [data-archive-item]').first().click({ force: true });

      const dialog = page.locator('[data-archive-lightbox]');
      await expect(dialog).toHaveJSProperty('open', true);
      const style = await dialog.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          filter: cs.backdropFilter || cs.getPropertyValue('-webkit-backdrop-filter'),
          background: cs.backgroundColor,
        };
      });
      expect(style.filter).toMatch(/blur\((2[4-9]|[3-9]\d)px\)/);
      // Sem tinta escura: fundo transparente.
      expect(style.background).toBe('rgba(0, 0, 0, 0)');
    });
  }
});
