import { openHomeMenu } from './fixtures/settle';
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

  // Os rótulos são os desenhos do Figma (#375), em texto desde a #706: a estrela do desenho não
  // pode encolher abaixo do antigo limite de 40 px.
  test('labels with the star stay larger than the old 40px cap', async ({ page, isMobile }) => {
    await page.goto('/');

    const { width, scale } = await page.evaluate(() => {
      const star = document.querySelector('.collage__text--designer .starred-label__star');
      const shell = document.querySelector<HTMLElement>('.home-shell');
      if (!(star instanceof HTMLElement) || !shell) {
        throw new Error('estrela do DESIGNER ou .home-shell ausente');
      }
      const portraitScale = Number.parseFloat(
        shell.style.getPropertyValue('--home-portrait-scale')
      );
      return {
        width: star.getBoundingClientRect().width,
        scale:
          Number(shell.dataset.homeScale ?? '1') *
          (Number.isFinite(portraitScale) && portraitScale > 0 ? portraitScale : 1),
      };
    });

    // Em px de desenho (largura na tela ÷ escala da composição), a estrela tem os 79 px nominais
    // (`--starred-label-star-width`) em qualquer tela: uma regra que a encolha, ou que volte a
    // travá-la perto do antigo limite de 40 px, cai abaixo de 70. O giro só aumenta a caixa.
    expect(width / scale).toBeGreaterThan(70);

    // Na tela, o limite antigo vale no desktop. No celular a Home é a mesma composição, encolhida
    // por inteiro até caber na tela (#312, `home-fit.ts`): no Pixel 5 a escala é ~0,17, e a
    // estrela aparece com ~14 px. A #760 achou esta falha no celular desde a #312 (418e73a),
    // quando a medida era 34,6 px; lá vale só a conta em px de desenho de cima.
    if (!isMobile) {
      expect(width).toBeGreaterThan(35);
    }
  });

  test('footer labels should be real links (item 7.11)', async ({ page }) => {
    await page.goto('/');
    // O menu aparece no estado "menu", depois de um gesto (#705).
    await openHomeMenu(page);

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

test.describe('Contato simplificada: card "Let’s talk!" (#268)', () => {
  // Os links (um por contato preenchido, #540) estão em `contact-page.spec.ts`.
  // A composição girada da página 16 (#627) está em `contact-page.spec.ts`.
  test('mostra o título pixelado em rosa sobre o fundo preto', async ({ page }) => {
    await page.goto('/contato');

    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'black');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    const card = page.locator('.contato-card');
    // Apóstrofo tipográfico, como no PDF (#627).
    await expect(card.locator('h1')).toHaveText('Let’s talk!');
    await expect(card.locator('h1')).toHaveCSS('color', 'rgb(255, 198, 247)');
    await expect(card.locator('.contato-card__link').first()).toBeVisible();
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
