import { expect, type Page, test } from './fixtures/test';

/**
 * #266 — botão "contato" no canto inferior direito de todas as páginas, que
 * abre uma caixa preta com os dados do `site.json` (fixture com placeholders).
 * #423 — visual de janela "contato.exe": X rosa, sem sombra nem `$color-accent`.
 */

const PINK = 'rgb(255, 198, 248)'; // $color-bg-pink
const ACCENT = '232, 82, 138'; // $color-accent (#e8528a), que não pode aparecer na caixa

const toggle = (page: Page) => page.locator('[data-contact-toggle]');
const panel = (page: Page) => page.locator('[data-contact-panel]');

async function expectBottomRight(page: Page) {
  const box = await toggle(page).boundingBox();
  const viewport = page.viewportSize();
  if (!box || !viewport) {
    throw new Error('sem caixa ou viewport');
  }
  expect(box.x + box.width).toBeGreaterThan(viewport.width - 64);
  // Na Home, sobe acima dos links da colagem: ainda no quarto de baixo.
  expect(box.y + box.height).toBeGreaterThan(viewport.height * 0.75);
}

test.describe('Caixa de contato flutuante (#266)', () => {
  for (const path of ['/', '/archive', '/about', '/colagens', '/branding']) {
    test(`aparece no canto inferior direito em ${path}`, async ({ page }) => {
      await page.goto(path);
      await expect(toggle(page)).toBeVisible();
      await expect(toggle(page)).toHaveText(/contato/i);
      await expectBottomRight(page);
      await expect(panel(page)).toBeHidden();
    });
  }

  test('abre a caixa preta com e-mail, Instagrams e sites, e fecha no X e no Esc', async ({
    page,
  }) => {
    await page.goto('/');
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(panel(page)).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Contato' })).toBeVisible();
    await expect(panel(page).evaluate((el) => getComputedStyle(el).backgroundColor)).resolves.toBe(
      'rgb(10, 10, 10)'
    );

    const links = panel(page).locator('a');
    await expect(links).toHaveText([
      'gabi@example.com',
      '@PLACEHOLDER_pessoal (abre em nova aba)',
      '@PLACEHOLDER_archive (abre em nova aba)',
      '@PLACEHOLDER_estudio (abre em nova aba)',
      'example.com/PLACEHOLDER_site (abre em nova aba)',
    ]);
    await expect(links.nth(0)).toHaveAttribute('href', 'mailto:gabi@example.com');
    await expect(links.nth(1)).toHaveAttribute('href', 'https://instagram.com/PLACEHOLDER_pessoal');
    await expect(links.nth(1)).toHaveAttribute('rel', 'noopener noreferrer');
    // #288: o Instagram do archive, entre o pessoal e o do estúdio.
    await expect(links.nth(2)).toHaveAttribute('href', 'https://instagram.com/PLACEHOLDER_archive');
    await expect(panel(page)).toContainText('Instagram do archive');
    await expect(panel(page)).not.toContainText(/telefone|tel:/i);
    await expect(panel(page).locator('a[href^="tel:"]')).toHaveCount(0);

    // A caixa abre ancorada no canto, dentro da viewport travada.
    const box = await panel(page).boundingBox();
    const viewport = page.viewportSize();
    if (!box || !viewport) {
      throw new Error('sem caixa ou viewport');
    }
    expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeGreaterThan(viewport.width - 64);
    expect(await page.evaluate(() => document.scrollingElement?.scrollTop ?? 0)).toBe(0);

    // O X tem foco ao abrir e fecha devolvendo o foco ao botão.
    const close = panel(page).locator('[data-contact-close]');
    await expect(close).toBeFocused();
    // #423: o X rosa em CSS da Lightbox do Acervo, sem imagem.
    await expect(close.locator('img')).toHaveCount(0);
    await expect(close).toHaveText('x');
    await expect(close.evaluate((el) => getComputedStyle(el).backgroundColor)).resolves.toBe(PINK);
    await close.click();
    await expect(panel(page)).toBeHidden();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle(page)).toBeFocused();

    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await expect(toggle(page)).toBeFocused();
  });

  for (const path of ['/', '/en', '/contato']) {
    test(`janela "contato.exe" em ${path} (#423)`, async ({ page }) => {
      await page.goto(path);
      const en = path.startsWith('/en');
      await expect(toggle(page)).toHaveText(en ? '★ contact.exe' : '★ contato.exe');
      await expect(toggle(page)).toHaveCSS('height', '44px');
      await toggle(page).click();
      await expect(panel(page)).toBeVisible();
      // Afundado quando aberto.
      await expect(toggle(page)).toHaveCSS('background-color', 'rgb(28, 28, 28)');
      await expect(panel(page)).toContainText(en ? '★ contact.exe' : '★ contato.exe');

      const title = panel(page).getByRole('heading', { name: en ? 'Contact' : 'Contato' });
      await expect(title).toHaveCSS('color', PINK);
      // A função vem do `about.footer.role` do site.json (fixture), em minúsculas.
      const role = panel(page).locator('[data-contact-role]');
      await expect(role).toHaveText('(˚｡* Designer & artista multimídia ˚｡*)');
      await expect(role).toHaveCSS('text-transform', 'lowercase');

      // Nenhuma sombra e nenhum rosa choque na caixa nem no botão.
      const styles = await page
        .locator('[data-contact-box], [data-contact-box] *')
        .evaluateAll((els) =>
          els.flatMap((el) =>
            [null, '::before', '::first-letter'].map((pseudo) => {
              const cs = getComputedStyle(el, pseudo);
              return [cs.boxShadow, cs.color, cs.backgroundColor, cs.borderTopColor].join('|');
            })
          )
        );
      for (const style of styles) {
        expect(style).not.toContain(ACCENT);
        expect(style.split('|')[0]).toBe('none');
      }
    });
  }

  test('em 320px a janela cabe sem rolagem horizontal (#423)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    // Sem a animação de abertura: mede a janela já no tamanho final.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/about');
    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    const box = await panel(page).boundingBox();
    if (!box) {
      throw new Error('sem caixa');
    }
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    // Nenhum filho passa da borda da janela (valor longo quebra dentro do campo).
    const childOverflow = await panel(page).evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(childOverflow).toBe(0);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
  });

  test('continua funcionando depois de trocar de rota (View Transitions)', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'navegação pelo menu da flor só no desktop aqui');
    await page.goto('/about');
    await toggle(page).click();
    await expect(panel(page)).toBeVisible();

    await page.locator('#nav-trigger').click();
    await page.locator('.nav-drawer__link[href="/archive"]').click();
    await expect(page).toHaveURL(/\/archive/);

    // A cópia nova chega fechada e liga uma vez só (um clique = um toggle).
    await expect(page.locator('[data-contact-box]')).toHaveCount(1);
    await expect(panel(page)).toBeHidden();
    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    await toggle(page).click();
    await expect(panel(page)).toBeHidden();
    await toggle(page).click();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
  });

  test('Esc com o menu da flor aberto fecha só o menu', async ({ page, isMobile }) => {
    test.skip(isMobile, 'menu da flor só no desktop aqui');
    await page.goto('/about');
    await toggle(page).click();
    await expect(panel(page)).toBeVisible();
    await page.locator('#nav-trigger').click();
    await expect(page.locator('#nav-drawer')).toHaveClass(/is-open/);

    // Primeiro Esc: só o menu. O segundo, logo em seguida (sem esperar o tween
    // do drawer), já fecha a caixa.
    await page.keyboard.press('Escape');
    await expect(page.locator('#nav-trigger')).toHaveAttribute('aria-expanded', 'false');
    await expect(panel(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();
    await expect(page.locator('#nav-drawer')).not.toHaveClass(/is-open/);
  });

  test('em inglês o título é "Contact"', async ({ page }) => {
    await page.goto('/en/about');
    await expect(toggle(page)).toHaveText(/contact/i);
    await toggle(page).click();
    await expect(panel(page).getByRole('heading', { name: 'Contact' })).toBeVisible();
    await expect(panel(page)).toContainText('Studio Instagram');
    await expect(panel(page)).toContainText('Archive Instagram');
  });

  // Com a composição a 85% e centrada (#375), o menu da colagem não fica mais colado no rodapé:
  // o que importa é o botão não cobrir nenhum link.
  test('na Home, não cobre os links da colagem', async ({ page }) => {
    await page.goto('/');
    const contact = await toggle(page).boundingBox();
    if (!contact) {
      throw new Error('sem caixa');
    }
    const links = page.locator('.collage__nav a');
    await expect(links.first()).toBeVisible();
    for (const box of await links.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect)
    )) {
      const overlaps =
        box.x < contact.x + contact.width &&
        contact.x < box.x + box.width &&
        box.y < contact.y + contact.height &&
        contact.y < box.y + box.height;
      expect(overlaps, JSON.stringify({ box, contact })).toBe(false);
    }
  });

  // O rodapé do /about e os links do card "Let's talk!" do /contato (#268).
  for (const [path, region] of [
    ['/about', '.about-panel__footer'],
    ['/contato', '.contato-card__links'],
  ]) {
    test(`não cobre o texto do canto de ${path}`, async ({ page }) => {
      await page.goto(path);
      const contact = await toggle(page).boundingBox();
      const spans = page.locator(`${region} > *`);
      await expect(spans.last()).toBeVisible();
      if (!contact) {
        throw new Error('sem caixa');
      }
      for (const box of await spans.evaluateAll((els) =>
        els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect)
      )) {
        const overlaps =
          box.x < contact.x + contact.width &&
          contact.x < box.x + box.width &&
          box.y < contact.y + contact.height &&
          contact.y < box.y + box.height;
        expect(overlaps).toBe(false);
      }
    });
  }

  test('não cobre o "recomeçar" do /colagens', async ({ page }) => {
    await page.goto('/colagens');
    const actions = await page.locator('.colagens__chrome').boundingBox();
    const contact = await toggle(page).boundingBox();
    if (!actions || !contact) {
      throw new Error('sem caixa');
    }
    const overlaps =
      actions.x < contact.x + contact.width &&
      contact.x < actions.x + actions.width &&
      actions.y < contact.y + contact.height &&
      contact.y < actions.y + actions.height;
    expect(overlaps).toBe(false);
  });

  test('não cobre o botão Debug da Home', async ({ page }) => {
    await page.goto('/?debug=1');
    const debug = page.locator('#home-debug-toggle');
    await expect(debug).toBeVisible();
    const a = await debug.boundingBox();
    const b = await toggle(page).boundingBox();
    if (!a || !b) {
      throw new Error('sem caixa');
    }
    expect(a.y + a.height).toBeLessThanOrEqual(b.y);
  });
});
