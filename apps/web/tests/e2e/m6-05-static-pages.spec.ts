import { expect, test } from './fixtures/test';

test.describe('Home collage adjustments (M6-05)', () => {
  // No Figma (#352) o chaveiro (caixa em x 281) encosta no ARTISTA MULTIMÍDIA (até x 342): o
  // texto fica por cima, legível, em vez de afastado como no mockup antigo do M6-05.
  test('ARTISTA MULTIMÍDIA fica por cima do chaveiro', async ({ page }) => {
    await page.goto('/');

    const layers = await page.evaluate(() => {
      const zOf = (selector: string) => {
        const visual = document.querySelector(`${selector} .collage-editable__visual`);
        if (!(visual instanceof HTMLElement)) {
          throw new Error(`missing collage element: ${selector}`);
        }
        return Number(getComputedStyle(visual).zIndex);
      };
      return { chaveiro: zOf('.collage__chaveiro'), text: zOf('.collage__text--artista') };
    });

    expect(layers.text).toBeGreaterThan(layers.chaveiro);
  });

  // Desde a #375 os rótulos são as imagens do Figma (estrela + letras): a estrela vem dentro da
  // imagem, que não pode encolher abaixo do antigo limite de 40 px.
  test('labels with the star stay larger than the old 40px cap', async ({ page }) => {
    await page.goto('/');

    const width = await page
      .locator('.collage__text--designer .starred-label__image')
      .evaluate((el) => el.getBoundingClientRect().width);

    expect(width).toBeGreaterThan(35);
  });

  test('footer labels should be real links (item 7.11)', async ({ page }) => {
    await page.goto('/');

    const links = page.locator('.collage__nav a.collage__nav-link');
    await expect(links).toHaveCount(6);
    await expect(links.nth(0)).toHaveAttribute('href', '/about');
    await expect(links.nth(1)).toHaveAttribute('href', '/archive');
    await expect(links.nth(2)).toHaveAttribute('href', '/colagens');
    await expect(links.nth(5)).toHaveAttribute('href', '/contato');

    await links.nth(0).focus();
    await expect(links.nth(0)).toBeFocused();
  });

  test('home should expose an h1 (item 7.15)', async ({ page }) => {
    await page.goto('/');

    const h1 = page.locator('.home-container h1');
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveClass(/visually-hidden/);
  });
});

test.describe('About Me content (M6-05)', () => {
  test('should render manifesto, clients, branding, trajectory and footer', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'pink');
    await expect(page.locator('h1.visually-hidden')).toHaveText('About me');
    await expect(page.locator('.about-panel__manifesto')).toContainText(
      'processos digitais e analógicos'
    );
    await expect(page.locator('.about-panel__manifesto')).toContainText('Aprecio muito');
    await expect(page.locator('.about-panel__clients li')).toHaveCount(23);
    await expect(page.locator('.about-panel__clients li').first()).toHaveText('ABDI, Brasil');
    await expect(page.locator('.about-panel__branding li')).toHaveCount(4);
    await expect(page.locator('.about-panel__jobs li')).toHaveCount(4);
    await expect(page.locator('.about-panel__footer')).toContainText('Brasília, Brasil');
    // O Figma não tem a linha vertical entre as colunas (#353).
    await expect(page.locator('.about-panel__rule')).toHaveCount(0);
  });

  test('column titles should use DynamicTitle', async ({ page }) => {
    await page.goto('/about');

    await expect(page.locator('.about-panel__clients .dynamic-title')).toHaveCount(1);
    await expect(page.locator('.about-panel__branding .dynamic-title')).toHaveCount(1);
    await expect(page.locator('.about-panel__trajectory .dynamic-title')).toHaveCount(2);
  });

  test('panel should fit the locked viewport without document scroll', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'panel fit-without-inner-scroll is a desktop mockup constraint');
    await page.goto('/about');

    const metrics = await page.evaluate(() => ({
      client: document.documentElement.clientHeight,
      scroll: document.documentElement.scrollHeight,
      panelScroll: document.querySelector('.about-panel')?.scrollHeight ?? 0,
      panelClient: document.querySelector('.about-panel')?.clientHeight ?? 0,
    }));

    expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1);
    expect(metrics.panelScroll).toBeLessThanOrEqual(metrics.panelClient + 1);
  });
});

test.describe('Contato simplificada: card "Let\'s talk!" (#268)', () => {
  test('mostra o título pixelado e os links ★ Instagram e ★ Email do site.json', async ({
    page,
  }) => {
    await page.goto('/contato');

    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'dark');
    const card = page.locator('.contato-card');
    await expect(card.locator('h1')).toHaveText("Let's talk!");
    await expect(card.locator('h1')).toHaveCSS('color', 'rgb(255, 198, 248)');

    const links = card.locator('.contato-card__link');
    await expect(links).toHaveCount(2);
    // O texto oculto de nova aba (#279) entra no texto do link.
    await expect(links.nth(0)).toHaveText('Instagram (abre em nova aba)');
    await expect(links.nth(1)).toHaveText('Email');
    // Mesmos campos `contact` da caixa flutuante (#266), do mirror do fixture.
    await expect(links.nth(0)).toHaveAttribute('href', 'https://instagram.com/PLACEHOLDER_pessoal');
    await expect(links.nth(0)).toHaveAttribute('target', '_blank');
    await expect(links.nth(1)).toHaveAttribute('href', 'mailto:gabi@example.com');
    const star = await links.nth(0).evaluate((el) => getComputedStyle(el, '::before').content);
    expect(star).toContain('★');
  });

  test('o manifesto, os clientes e a trajetória saem da página', async ({ page }) => {
    await page.goto('/contato');

    await expect(page.locator('.contato-card')).toBeVisible();
    await expect(page.locator('.contato-panel')).toHaveCount(0);
    await expect(page.getByText('ABDI, Brasil')).toHaveCount(0);
    await expect(page.getByText('Brasília, Brasil')).toHaveCount(0);
  });

  test('cabe na viewport travada sem rolagem', async ({ page }) => {
    await page.goto('/contato');

    const metrics = await page.evaluate(() => ({
      client: document.documentElement.clientHeight,
      scroll: document.documentElement.scrollHeight,
      cardScroll: document.querySelector('.contato-card')?.scrollHeight ?? 0,
      cardClient: document.querySelector('.contato-card')?.clientHeight ?? 0,
    }));

    expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1);
    expect(metrics.cardScroll).toBeLessThanOrEqual(metrics.cardClient + 1);
  });
});
