import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { relativeLuminance } from '../../src/lib/hover-luminance';
import { expectMusicState } from './fixtures/corner';
import { settleNavigation, settlePage } from './fixtures/settle';
import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * Halo dos controles do canto superior direito (#703): o voltar, a casinha da Home (#707), o globo
 * do idioma e o alto-falante da música trocam a sombra branca do #393 (`drop-shadow` com brilho) pelo halo dos
 * itens do menu da flor e da Home (filtro SVG de dilatação, `CornerHalo`). Vale sempre, como a
 * sombra valia, na cor do fundo da página: sobre o fundo liso não aparece; quando algo passa por
 * trás do canto (a mídia escura do case, o texto do About rolando no celular), aparece. Na mídia
 * de hover escura (`data-hover-bg='dark'`, #81) vira o quase-preto.
 *
 * O contraste medido (4,5:1) fica no `chrome-contrast.spec.ts`; aqui, o que é o contorno e quando
 * ele se vê.
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
/** PNG 8×8 rgb(18,32,36): a pintura escura da Langart (como no `chrome-contrast.spec.ts`). */
const DARK_PNG = readFileSync(join(FIXTURES, 'r2-image-dark.png'));
const SILENCE = readFileSync(join(FIXTURES, 'silence.mp3'));

const MANIFEST = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['lullaby'],
  items: { lullaby: { id: 'lullaby', key: 'music/lullaby.mp3', title: 'Lullaby', ext: 'mp3' } },
};

/** Os elementos que levam o filtro (o do idioma e o da música são os wrappers dos botões). */
const FILTERED = {
  VOLTAR: '.return-button',
  CASINHA: '.home-button',
  IDIOMA: '.locale-switch',
  MÚSICA: '.music-player',
} as const;

/** `#f2f2f2`, o fundo claro: a cor do halo no case (página clara com mídia escura). */
const PAGE_LIGHT = relativeLuminance(0xf2, 0xf2, 0xf2);

/** Playlist mockada e autoplay bloqueado: o MÚSICA aparece, em "aguardando". */
async function mockMusic(page: Page) {
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException('autoplay bloqueado no teste', 'NotAllowedError'));
  });
  await page.route('**/catalogs/music.manifest.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(MANIFEST),
    })
  );
  await page.route('**/music/*.mp3*', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/mpeg', body: SILENCE })
  );
}

async function openPage(page: Page, path: string) {
  await page.goto(path);
  await settlePage(page);
  await expectMusicState(page, 'waiting');
}

/** O case da Langart com a primeira mídia (de ponta a ponta, atrás do canto) escura. */
async function openDarkCase(page: Page) {
  await page.route(/\/showcase\/langart\.(png|webp|avif)/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: DARK_PNG })
  );
  await openPage(page, '/showcase/langart');
  await page.waitForFunction(() =>
    Array.from(document.images).some(
      (img) => img.currentSrc.includes('langart') && img.complete && img.naturalWidth > 0
    )
  );
}

/** Sombras e filtro computados de um controle. */
const shadowsOf = (locator: Locator) =>
  locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return { filter: style.filter, textShadow: style.textShadow, boxShadow: style.boxShadow };
  });

/** O filtro referenciado existe e é o halo de dilatação (e não uma sombra). */
const haloPrimitives = (page: Page, id: string) =>
  page.evaluate((filterId) => {
    const filter = document.getElementById(filterId);
    if (!(filter instanceof SVGFilterElement)) {
      return null;
    }
    return {
      morphology: filter.querySelector('feMorphology')?.getAttribute('operator') ?? null,
      shadows: filter.querySelectorAll('feDropShadow, feOffset').length,
    };
  }, id);

/** Luminâncias (ordenadas) do recorte do controle, decodificado no navegador. */
async function cropLuminances(page: Page, locator: Locator): Promise<number[]> {
  const png = await locator.screenshot({ animations: 'disabled' });
  const rgb = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('sem contexto 2d');
    }
    context.drawImage(bitmap, 0, 0);
    return Array.from(context.getImageData(0, 0, bitmap.width, bitmap.height).data);
  }, png.toString('base64'));
  const out: number[] = [];
  for (let i = 0; i < rgb.length; i += 4) {
    out.push(relativeLuminance(rgb[i], rgb[i + 1], rgb[i + 2]));
  }
  return out.sort((a, b) => a - b);
}

const CONTROL_LOCATORS = (page: Page) => ({
  VOLTAR: page.locator('#return-button'),
  CASINHA: page.locator('#home-button'),
  IDIOMA: page.locator('[data-locale-switch] [data-locale-option]'),
  MÚSICA: page.locator('[data-music-toggle]'),
});

/** RGB do recorte do controle (sem animação). */
async function cropRgb(page: Page, locator: Locator): Promise<number[]> {
  const png = await locator.screenshot({ animations: 'disabled' });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('sem contexto 2d');
    }
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    return Array.from(data).filter((_, i) => i % 4 !== 3);
  }, png.toString('base64'));
}

/**
 * Pixels do recorte que mudam quando o halo sai (`filter: none`), com folga de `tolerance` níveis
 * por canal. O recorte é o mesmo nos dois (o filtro não muda o layout).
 */
async function haloFootprint(page: Page, locator: Locator, tolerance = 6): Promise<number> {
  const withHalo = await cropRgb(page, locator);
  const style = await page.addStyleTag({
    content:
      '.return-button, .home-button, .locale-switch, .music-player { filter: none !important; }',
  });
  const without = await cropRgb(page, locator);
  await style.evaluate((el) => (el as Element).remove());
  expect(without.length).toBe(withHalo.length);
  let changed = 0;
  for (let i = 0; i < withHalo.length; i += 3) {
    if (
      Math.max(
        Math.abs(withHalo[i] - without[i]),
        Math.abs(withHalo[i + 1] - without[i + 1]),
        Math.abs(withHalo[i + 2] - without[i + 2])
      ) > tolerance
    ) {
      changed += 1;
    }
  }
  return changed;
}

/** O halo aparece de fato sobre a mídia escura: pixel claro na cor do fundo e uma parte sólida. */
async function expectHaloDrawnOnDark(page: Page) {
  for (const [name, locator] of Object.entries(CONTROL_LOCATORS(page))) {
    const sorted = await cropLuminances(page, locator);
    const lightest = sorted[sorted.length - 1];
    expect(lightest, `${name}: pixel mais claro ${lightest.toFixed(3)}`).toBeGreaterThan(
      PAGE_LIGHT - 0.03
    );
    // Borda firme (halo sólido, não brilho): uma parte do recorte é a própria cor do halo.
    const solid = sorted.filter((l) => Math.abs(l - PAGE_LIGHT) < 0.02).length;
    expect(solid / sorted.length, `${name}: fração do halo sólido`).toBeGreaterThan(0.05);
  }
}

test.describe('Halo dos controles do canto (#703)', () => {
  test.use({ viewport: { width: 1512, height: 982 } });

  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'medido no desktop');
    await mockMusic(page);
  });

  test('sobre a mídia escura do case, VOLTAR, CASINHA, IDIOMA e MÚSICA têm o halo, sem sombra', async ({
    page,
  }) => {
    await openDarkCase(page);
    expect(await haloPrimitives(page, 'corner-halo-light')).toEqual({
      morphology: 'dilate',
      shadows: 0,
    });

    for (const [name, selector] of Object.entries(FILTERED)) {
      const { filter, textShadow, boxShadow } = await shadowsOf(page.locator(selector));
      expect(filter, `${name}: filtro`).toMatch(/^url\("?#corner-halo-light"?\)$/);
      expect(filter, `${name}: sem drop-shadow`).not.toMatch(/drop-shadow/);
      expect(textShadow, `${name}: text-shadow`).toBe('none');
      expect(boxShadow, `${name}: box-shadow`).toBe('none');
    }

    // O halo é desenhado de fato (o `url(#…)` resolve): o pixel mais claro do recorte é o halo na
    // cor do fundo da página. Sem ele, só há a mídia escura e o texto escuro. No WebKit, isto
    // também prova que o seletor de idioma é pintado (com `overflow: visible clip` na sigla e o
    // filtro no `.locale-switch`, o link inteiro sumia).
    await expectHaloDrawnOnDark(page);
  });

  test('mídia de hover escura: halo escuro; clara: halo na cor da página', async ({ page }) => {
    // O atributo vem do `hover-contrast` (medido com a mídia real nos `@r2-media` do m6-06); aqui
    // só o que o CSS faz com ele, numa página lisa, onde o halo da página não aparece.
    await openPage(page, '/about');
    expect(await haloPrimitives(page, 'corner-halo-dark')).toEqual({
      morphology: 'dilate',
      shadows: 0,
    });
    for (const tone of ['dark', 'light'] as const) {
      await page.evaluate((value) => {
        for (const el of document.querySelectorAll<HTMLElement>(
          '.return-button, .home-button, .locale-switch, .music-player'
        )) {
          el.dataset.hoverBg = value;
        }
      }, tone);
      const expected = tone === 'dark' ? 'corner-halo-dark' : 'corner-halo-pink';
      for (const [name, selector] of Object.entries(FILTERED)) {
        const { filter } = await shadowsOf(page.locator(selector));
        expect(filter, `${name} (${tone})`).toMatch(new RegExp(`^url\\("?#${expected}"?\\)$`));
      }
    }
  });

  for (const { path, tone } of [
    { path: '/', tone: 'light' },
    { path: '/about', tone: 'pink' },
    { path: '/contato', tone: 'black' },
  ]) {
    test(`${path}: no fundo liso o halo existe, mas o canto fica igual ao fundo`, async ({
      page,
    }) => {
      await openPage(page, path);
      for (const [name, selector] of Object.entries(FILTERED)) {
        const { filter, textShadow, boxShadow } = await shadowsOf(page.locator(selector));
        expect(filter, `${name}: filtro`).toMatch(
          new RegExp(`^url\\("?#corner-halo-${tone}"?\\)$`)
        );
        expect(textShadow, `${name}: text-shadow`).toBe('none');
        expect(boxShadow, `${name}: box-shadow`).toBe('none');
      }
      // Sem nada atrás, tirar o halo não muda nenhum pixel visível do canto (o "voltar" da Home
      // fica escondido e mede 0 px de opacidade: entra igual).
      for (const [name, locator] of Object.entries(CONTROL_LOCATORS(page))) {
        if (!(await locator.isVisible())) {
          continue;
        }
        const changed = await haloFootprint(page, locator);
        expect(changed, `${name}: pixels que o halo muda no fundo liso`).toBe(0);
      }
    });
  }

  test('About no celular: com o texto rolado por trás do canto, o halo aparece', async ({
    page,
  }) => {
    // 430 px: acima do `$corner-row-full-min` (389, #707) o "voltar" tem a palavra, e o texto atrás
    // cruza mais pixels do que só a seta.
    await page.setViewportSize({ width: 430, height: 932 });
    await openPage(page, '/about');
    // Rola o painel até a primeira linha cujo texto (a tinta, não a caixa do bloco) cruza o
    // "voltar" ficar atrás dele.
    const placed = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('.about-panel');
      const target = document.querySelector('#return-button');
      if (!panel || !target) {
        return false;
      }
      const t = target.getBoundingClientRect();
      const lines = [
        ...document.querySelectorAll<HTMLElement>(
          '.about-panel__line, .about-panel__stagger-line, .about-panel__list li'
        ),
      ];
      const inkOf = (el: HTMLElement) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect();
      };
      const line = lines.find((el) => {
        const ink = inkOf(el);
        return ink.left < t.left && ink.right > t.left + t.width / 2 && ink.top > t.bottom;
      });
      if (!line) {
        return false;
      }
      panel.scrollTop += inkOf(line).top - t.top;
      return true;
    });
    expect(placed, 'uma linha do About cruza o "voltar"').toBe(true);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));

    const voltar = CONTROL_LOCATORS(page).VOLTAR;
    const changed = await haloFootprint(page, voltar);
    expect(changed, 'VOLTAR: pixels que o halo cobre do texto atrás').toBeGreaterThan(20);
  });

  test('o halo segue a navegação dos controles persistidos (About → Branding → case)', async ({
    page,
  }) => {
    await page.route(/\/showcase\/langart\.(png|webp|avif)/, (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: DARK_PNG })
    );
    await openPage(page, '/about');
    const voltar = page.locator('.return-button');
    // Marca no nó: prova que é o mesmo controle persistido, e não um novo do SSR.
    await voltar.evaluate((el) => {
      (el as HTMLElement & { __persisted?: boolean }).__persisted = true;
    });

    await page.locator('#nav-trigger').click();
    const drawer = page.locator('#nav-drawer');
    // Prazo maior: no WebKit com a máquina carregada a abertura do menu passou dos 5 s.
    await expect
      .poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity), { timeout: 15_000 })
      .toBe('1');
    await page.locator('.nav-drawer__link[href="/branding"]').click();
    await expect(page.locator('body')).toHaveAttribute('data-nav-current', '/branding');
    // O `data-nav-current` muda na troca, com a view transition ainda rodando: no WebKit o clique
    // caía na camada da transição (o `elementFromPoint` no centro do link devolve o `<html>`) e, com
    // a máquina carregada, a página do case não chegava em 5 s. Espera a transição acabar (#707).
    await settleNavigation(page);

    await page.locator('a[href="/showcase/langart"]').first().click();
    await expect(page).toHaveURL(/\/showcase\/langart$/, { timeout: 15_000 });
    await settlePage(page);
    await page.waitForFunction(() =>
      Array.from(document.images).some(
        (img) => img.currentSrc.includes('langart') && img.complete && img.naturalWidth > 0
      )
    );
    expect(
      await voltar.evaluate((el) => (el as HTMLElement & { __persisted?: boolean }).__persisted)
    ).toBe(true);
    // A cor da página nova (o claro), e não a do About: o WebKit mantinha o rosa quando a cor vinha
    // de uma variável herdada do `body`.
    await expect(voltar).toHaveCSS('filter', /#corner-halo-light/);
    await expectHaloDrawnOnDark(page);
  });
});
