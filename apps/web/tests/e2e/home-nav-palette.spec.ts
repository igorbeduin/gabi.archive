import { expect, type Page, test } from './fixtures/test';

/**
 * #702 — paleta da Gabi no menu da Home: cada item pinta o halo (o `feFlood` do filtro) na sua cor
 * da paleta, com a letra escura; e o rosa do "About me" é o mesmo do fundo do About, do halo dos
 * rótulos do menu da flor, das bandejas do /colagens e dos brilhinhos: um rosa só.
 */

/** Item do menu → cor da paleta (a distribuição proposta, a aprovar no beta). */
const PALETTE: Record<string, string> = {
  '/about': 'rgb(255, 198, 247)', // rosa #ffc6f7
  '/archive': 'rgb(213, 211, 229)', // lilás #d5d3e5
  '/colagens': 'rgb(232, 209, 230)', // rosa lavado #e8d1e6
  '/branding': 'rgb(174, 144, 186)', // roxinho #ae90ba
  '/trabalhos': 'rgb(149, 183, 183)', // verde escuro #95b7b7
  '/contato': 'rgb(188, 202, 203)', // verde clarinho #bccacb
};
const PINK = PALETTE['/about'];
/** Letra escura dos rótulos (`$color-text-dark`, #1a1a1a): o teste unitário mede o contraste. */
const INK = 'rgb(26, 26, 26)';

/** Por item do menu da Home: o destino e, por linha, a cor pintada pelo filtro e a da letra. */
function readHomeNav(page: Page) {
  return page.locator('.collage__nav .collage__nav-link').evaluateAll((links) =>
    links.map((link) => ({
      href: link.getAttribute('href') ?? '',
      labels: [...link.querySelectorAll('.halo-title')].map((title) => {
        const flood = title.querySelector('[data-halo-flood]');
        const fill = title.querySelector('.halo-title__fill');
        return {
          flood: flood ? getComputedStyle(flood).floodColor : '',
          ink: fill ? getComputedStyle(fill).color : '',
        };
      }),
    }))
  );
}

/** Cor de uma propriedade CSS resolvida numa cor real (o `--x` sozinho volta como texto). */
function resolvedColor(page: Page, selector: string, variable: string) {
  return page
    .locator(selector)
    .first()
    .evaluate((el, name) => {
      const probe = document.createElement('span');
      probe.style.color = getComputedStyle(el).getPropertyValue(name).trim();
      el.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }, variable);
}

test.describe('menu da Home: paleta da Gabi (#702)', () => {
  test('cada item pinta o halo na sua cor da paleta, com letra escura', async ({ page }) => {
    await page.goto('/');
    const items = await readHomeNav(page);
    expect(items.map((item) => item.href)).toEqual(Object.keys(PALETTE));
    for (const item of items) {
      expect(item.labels.length, item.href).toBeGreaterThan(0);
      for (const label of item.labels) {
        expect(label.flood, `${item.href} feFlood`).toBe(PALETTE[item.href]);
        expect(label.ink, `${item.href} letra`).toBe(INK);
      }
    }
    // Trabalhos / Selecionados: as duas linhas na mesma cor.
    expect(items.find((item) => item.href === '/trabalhos')?.labels).toHaveLength(2);
  });

  test('o rosa do About me é o do fundo do About, do menu da flor, das bandejas e dos brilhinhos', async ({
    page,
  }) => {
    await page.goto('/');
    const [about] = (await readHomeNav(page)).filter((item) => item.href === '/about');
    expect(about.labels[0].flood).toBe(PINK);
    // Brilhinhos (#701): a cor que a camada passa ao canvas.
    expect(await resolvedColor(page, '#pixel-trail-layer', '--pixel-trail-color')).toBe(PINK);
    // Menu da flor no fundo claro: halo rosa nos rótulos que não são a página atual (#628). Aberto
    // no Acervo, de fundo claro: na Home a flor fica escondida e, desde a #769, não pega o clique
    // (este teste a clicava invisível, por cima da colagem).
    await page.goto('/archive');
    await expect(page.locator('body')).toHaveAttribute('data-bg-color', 'light');
    await page.locator('#nav-trigger').click();
    const drawerFlood = page
      .locator('.nav-drawer__link:not(.nav-drawer__link--current) [data-halo-flood]')
      .first();
    await expect
      .poll(() => drawerFlood.evaluate((el) => getComputedStyle(el).floodColor))
      .toBe(PINK);

    await page.goto('/about');
    await expect(page.locator('body')).toHaveCSS('background-color', PINK);

    await page.goto('/colagens');
    await expect(page.locator('[data-colagens-tray]').first()).toHaveCSS('border-top-color', PINK);
  });

  test('a barra do Lightbox deriva os tons do rosa e, no padrão, dá os hex de antes (#748)', async ({
    page,
  }) => {
    await page.goto('/archive');
    // Cada `--sb-*` é `oklch(from var(--nav-about) …)`: o canvas converte para sRGB.
    const tones = await page.locator('.archive-lightbox__images').evaluate((el) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const style = getComputedStyle(el);
      return ['--sb-track', '--sb-dark', '--sb-inner', '--sb-ff'].map((name) => {
        const probe = document.createElement('span');
        probe.style.color = style.getPropertyValue(name).trim();
        el.appendChild(probe);
        const color = getComputedStyle(probe).color;
        probe.remove();
        context?.clearRect(0, 0, 1, 1);
        if (context) {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
        }
        return [...(context?.getImageData(0, 0, 1, 1).data ?? [])].slice(0, 3);
      });
    });
    const before = [
      [255, 233, 251], // #ffe9fb trilho
      [176, 79, 151], // #b04f97 bisel escuro
      [224, 138, 203], // #e08acb sombra do polegar
      [255, 143, 224], // #ff8fe0 polegar do Firefox
    ];
    tones.forEach((rgb, i) => {
      rgb.forEach((channel, c) => {
        expect(Math.abs(channel - before[i][c]), `tom ${i}: ${rgb}`).toBeLessThanOrEqual(4);
      });
    });
  });
});
