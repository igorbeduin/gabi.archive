import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrastRatio, relativeLuminance } from '../../src/lib/hover-luminance';
import { expectMusicState } from './fixtures/corner';
import { settlePage } from './fixtures/settle';
import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * Contraste dos controles fixos do canto (VOLTAR, CASINHA da Home, globo do idioma, MÚSICA) sobre
 * qualquer fundo (#393), com os ícones pixel do #539 e a casinha da #707.
 *
 * A métrica é a da issue: no recorte de cada controle, o glifo (média dos 6% de pixels mais
 * escuros) contra o que está colado nele (média dos 6% mais claros: fundo ou halo). Sem o halo
 * (`_chrome-halo.scss`, o do menu desde o #703), o texto escuro sobre a mídia escura fica em ~1:1.
 * Quando o halo existe e quando não existe: `corner-halo.spec.ts`.
 */

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
/** PNG 8×8 rgb(18,32,36): a pintura escura da Langart, medida na produção. */
const DARK_PNG = readFileSync(join(FIXTURES, 'r2-image-dark.png'));
const SILENCE = readFileSync(join(FIXTURES, 'silence.mp3'));

const MIN_CONTRAST = 4.5;
const EDGE_FRACTION = 0.06;
/**
 * Folga do "sem aro visível" no fundo liso. A issue pedia +0,01, mas com a sombra do #393 o
 * Chromium arredondava a composição dos `drop-shadow` encadeados em 8 bits e devolvia pixels do aro
 * 1 a 2 níveis acima do fundo (rgb 244 sobre o `#f2f2f2`, +0,017), mesmo com o aro na cor do fundo.
 * Com o halo do #703 a folga fica: o filtro vale sempre (na cor do fundo, como a sombra) e
 * a composição do filtro também passa por 8 bits. Um aro de fato visível passa longe: branco sobre
 * o `#f2f2f2` é +0,11.
 */
const FLAT_BACKGROUND_TOLERANCE = 0.02;

const MANIFEST = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['lullaby'],
  items: { lullaby: { id: 'lullaby', key: 'music/lullaby.mp3', title: 'Lullaby', ext: 'mp3' } },
};

/** Playlist mockada (como no `music-player.spec.ts`) e autoplay bloqueado: o MÚSICA fica em "aguardando". */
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

/** A primeira mídia da Langart (`showcase/langart.png`, de ponta a ponta) vira o PNG escuro. */
async function serveDarkLangart(page: Page) {
  await page.route(/\/showcase\/langart\.(png|webp|avif)/, (route) =>
    route.fulfill({ status: 200, contentType: 'image/png', body: DARK_PNG })
  );
}

async function openPage(page: Page, path: string) {
  await page.goto(path);
  await settlePage(page);
  await expectMusicState(page, 'waiting');
}

async function openLangart(page: Page) {
  await openPage(page, '/showcase/langart');
  await page.waitForFunction(() =>
    Array.from(document.images).some(
      (img) => img.currentSrc.includes('langart') && img.complete && img.naturalWidth > 0
    )
  );
}

/** Luminância relativa de cada pixel do recorte, decodificado no navegador (sem dependência nova). */
async function cropLuminances(
  page: Page,
  locator: Locator,
  options: { animations?: 'disabled' | 'allow' } = {}
): Promise<number[]> {
  const png = await locator.screenshot({ animations: options.animations ?? 'disabled' });
  const rgb = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('sem contexto 2d');
    }
    context.drawImage(bitmap, 0, 0);
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    const out: number[] = [];
    for (let i = 0; i < data.length; i += 4) {
      out.push(data[i], data[i + 1], data[i + 2]);
    }
    return out;
  }, png.toString('base64'));
  const luminances: number[] = [];
  for (let i = 0; i < rgb.length; i += 3) {
    luminances.push(relativeLuminance(rgb[i], rgb[i + 1], rgb[i + 2]));
  }
  return luminances.sort((a, b) => a - b);
}

function edgeContrast(sorted: number[]): number {
  const n = Math.max(1, Math.round(sorted.length * EDGE_FRACTION));
  const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
  return contrastRatio(mean(sorted.slice(0, n)), mean(sorted.slice(-n)));
}

async function measure(
  page: Page,
  locator: Locator,
  options?: { animations?: 'disabled' | 'allow' }
) {
  return edgeContrast(await cropLuminances(page, locator, options));
}

const controls = (page: Page) => ({
  VOLTAR: page.locator('#return-button'),
  CASINHA: page.locator('#home-button'),
  IDIOMA: page.locator('[data-locale-switch] [data-locale-option]'),
  MÚSICA: page.locator('[data-music-toggle]'),
});

async function expectReadable(page: Page) {
  for (const [name, locator] of Object.entries(controls(page))) {
    const ratio = await measure(page, locator);
    expect(ratio, `${name}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(MIN_CONTRAST);
  }
}

/** Tab até o controle (no máximo 40 vezes): o `:focus-visible` só vem do teclado. */
async function tabTo(page: Page, locator: Locator) {
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    if (await locator.evaluate((el) => el === document.activeElement)) {
      return;
    }
  }
  throw new Error('o controle não recebeu o foco pelo Tab');
}

test.describe('Contraste dos controles do canto (#393)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'medido em 1920×1080, no desktop');
    await mockMusic(page);
  });

  test('VOLTAR, CASINHA, IDIOMA e MÚSICA ficam legíveis sobre a mídia escura', async ({ page }) => {
    await serveDarkLangart(page);
    await openLangart(page);
    await expectReadable(page);
  });

  test('controle: sem o contorno, o VOLTAR some na mídia escura', async ({ page }) => {
    // Prova que a mídia está mesmo atrás do canto: sem isto, o teste acima passaria à toa.
    await serveDarkLangart(page);
    await openLangart(page);
    await page.addStyleTag({
      content:
        '.return-button, .home-button, .locale-switch, .music-player { filter: none !important; }',
    });
    const ratio = await measure(page, controls(page).VOLTAR);
    expect(ratio, `VOLTAR sem contorno: ${ratio.toFixed(2)}:1`).toBeLessThan(MIN_CONTRAST);
  });

  test('VOLTAR, CASINHA, IDIOMA e MÚSICA ficam legíveis sobre a mídia cinza média', async ({
    page,
  }) => {
    // O PNG padrão do fixture é rgb(128,128,128): derruba o `mix-blend-mode: difference`.
    await openLangart(page);
    await expectReadable(page);
  });

  test('foco e hover mantêm o contraste sobre a mídia escura', async ({ page }) => {
    await serveDarkLangart(page);
    await openLangart(page);
    const { VOLTAR, CASINHA, IDIOMA, MÚSICA } = controls(page);

    for (const [name, locator] of Object.entries({ VOLTAR, CASINHA, IDIOMA, MÚSICA })) {
      await tabTo(page, locator);
      expect(await locator.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
      await expect(locator).toHaveCSS('outline-style', 'solid');
      await expect(locator).toHaveCSS('outline-width', '2px');
      const ratio = await measure(page, locator);
      expect(ratio, `${name} com foco: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(MIN_CONTRAST);
    }

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    for (const [name, locator] of Object.entries({ CASINHA, IDIOMA, MÚSICA })) {
      await locator.hover();
      const ratio = await measure(page, locator);
      expect(ratio, `${name} com hover: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(
        MIN_CONTRAST
      );
    }
  });

  test('o ponto mais fraco do piscar do MÚSICA continua legível no fundo claro', async ({
    page,
  }) => {
    await openPage(page, '/archive');
    const toggle = controls(page).MÚSICA;
    await page.evaluate(() => {
      for (const animation of document.getAnimations()) {
        if (
          animation instanceof CSSAnimation &&
          animation.animationName.includes('music-player-blink')
        ) {
          animation.pause();
          const duration = Number(animation.effect?.getComputedTiming().duration ?? 0);
          animation.currentTime = duration / 2;
        }
      }
    });
    const blinking = await page.evaluate(() =>
      document
        .getAnimations()
        .some((a) => a instanceof CSSAnimation && a.animationName.includes('music-player-blink'))
    );
    expect(blinking, 'o "aguardando" pisca').toBe(true);
    const ratio = await measure(page, toggle, { animations: 'allow' });
    expect(ratio, `MÚSICA no meio do piscar: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(
      MIN_CONTRAST
    );
  });

  for (const { path, background } of [
    { path: '/archive', background: [0xf2, 0xf2, 0xf2] },
    { path: '/about', background: [0xff, 0xc6, 0xf8] },
  ]) {
    test(`${path}: o contorno some no fundo liso (visual do Figma)`, async ({ page }) => {
      await openPage(page, path);
      await expect(page.locator('#return-button')).toHaveCSS('color', 'rgb(26, 26, 26)');
      const pageLuminance = relativeLuminance(background[0], background[1], background[2]);

      for (const [name, locator] of Object.entries(controls(page))) {
        const sorted = await cropLuminances(page, locator);
        const lightest = sorted[sorted.length - 1];
        expect(lightest, `${name}: pixel mais claro ${lightest.toFixed(3)}`).toBeLessThanOrEqual(
          pageLuminance + FLAT_BACKGROUND_TOLERANCE
        );
      }
      for (const selector of [
        '.return-button',
        '.home-button',
        '.locale-switch',
        '.music-player',
      ]) {
        await expect(page.locator(selector)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      }
    });
  }

  test('/contato: o texto do canto continua claro', async ({ page }) => {
    await openPage(page, '/contato');
    await expect(page.locator('#return-button')).toHaveCSS('color', 'rgb(245, 245, 240)');
  });
});
