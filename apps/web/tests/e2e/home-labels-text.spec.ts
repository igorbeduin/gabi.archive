import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { openHomeMenu, settleHome, settleScrollTweens } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Rótulos DESIGNER GRÁFICO e ARTISTA MULTIMÍDIA com texto de verdade (#706).
 *
 * Eles eram imagens do Figma (estrela + letras, #375) e não traduziam em /en. Agora são texto em
 * Archivo Narrow, com a mesma fonte, tamanho e posição das letras da imagem: o PT fica igual ao de
 * antes, e o EN mostra os rótulos traduzidos. As caixas são as das imagens antigas, medidas no
 * código de antes (em px de desenho do quadro de 1920 × 1080): o layout salvo da colagem guarda o
 * canto e o giro em torno do centro de cada peça, e uma caixa de outro tamanho moveria as peças.
 */

const LABELS = [
  {
    id: 'text-designer',
    pt: 'DESIGNER GRÁFICO',
    en: 'GRAPHIC DESIGNER',
    reference: 'rotulo-designer.png',
    star: '/images/estrela-80.webp',
    // A imagem de antes (200 × 212 em (372, 140)) e a peça em volta dela (200 × 217).
    label: { x: 372, y: 140, width: 200, height: 212 },
    labelEn: { x: 372, y: 140, width: 200, height: 212 },
    piece: { x: 372, y: 140, width: 200, height: 217 },
  },
  {
    id: 'text-artista',
    pt: 'ARTISTA MULTIMÍDIA',
    en: 'MULTIMEDIA ARTIST',
    reference: 'rotulo-artista.png',
    star: '/images/estrela-73.webp',
    label: { x: 137, y: 442, width: 205, height: 200 },
    // Em inglês, "MULTIMEDIA" não cabe em 205: a caixa do desenho cresce 16 px para a esquerda
    // (decisão do dono na #706), com a borda direita e a peça em volta no mesmo lugar.
    labelEn: { x: 121, y: 442, width: 221, height: 200 },
    piece: { x: 137, y: 442, width: 205, height: 205 },
  },
] as const;

const TOLERANCE = 1;

/**
 * As imagens do Figma de antes, que saíram do site na #706: as cópias em `fixtures/` são a
 * referência do teste visual, lidas do disco.
 */
const referenceDataUrl = (file: string) =>
  `data:image/png;base64,${readFileSync(join(import.meta.dirname, 'fixtures', file)).toString('base64')}`;
const item = (id: string) => `[data-collage-editor-item="${id}"]`;

type Box = { x: number; y: number; width: number; height: number };

/** Caixa em px de desenho: desfaz a escala da Home, centrada no shell (como em home-figma-layout). */
async function frameBox(page: Page, locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('sem caixa');
  }
  const { k, cx, cy } = await page.locator('[data-home-sections]').evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      k: Number(el.getAttribute('data-home-scale') ?? '1'),
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
    };
  });
  return {
    x: 960 + (box.x - cx) / k,
    y: 540 + (box.y - cy) / k,
    width: box.width / k,
    height: box.height / k,
  };
}

function expectBox(actual: Box, expected: Partial<Box>, label: string) {
  for (const key of Object.keys(expected) as (keyof Box)[]) {
    expect(
      Math.abs(actual[key] - (expected[key] ?? 0)),
      `${label} ${key}: ${actual[key]} para ${expected[key]}`
    ).toBeLessThanOrEqual(TOLERANCE);
  }
}

async function openHome(page: Page, path: string) {
  await page.addInitScript(() => {
    localStorage.setItem('gabi-debug', '0');
  });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(path);
  await settleHome(page);
  // A dica e o menu aparecem no estado "menu", depois de um gesto (#705).
  await openHomeMenu(page);
}

test.describe('rótulos da Home em texto (#706)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'as medidas são as do quadro do desktop');
  });

  for (const locale of ['pt', 'en'] as const) {
    test(`${locale}: os rótulos são texto visível no idioma da página, na caixa da imagem de antes`, async ({
      page,
    }) => {
      await openHome(page, locale === 'pt' ? '/' : '/en');
      for (const spec of LABELS) {
        const label = page.locator(`${item(spec.id)} [data-starred-label]`);
        const text = label.locator('.starred-label__text');
        await expect(text, spec.id).toHaveText(spec[locale]);
        await expect(text, spec.id).toBeVisible();
        await expect(text, spec.id).not.toHaveClass(/visually-hidden/);
        // Texto de verdade, na fonte das letras do desenho.
        await expect(text).toHaveCSS('font-weight', '400');
        expect(await text.evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(
          /^"Archivo Narrow"/
        );
        // Nenhuma imagem com as letras: só a estrela, decorativa.
        const images = label.locator('img');
        await expect(images, spec.id).toHaveCount(1);
        await expect(images).toHaveAttribute('src', spec.star);
        await expect(images).toHaveAttribute('alt', '');
        await expect(page.locator(`${item(spec.id)} img[src*="rotulo-"]`)).toHaveCount(0);
        // A caixa do rótulo: a da imagem de antes em PT (205 no ARTISTA), a alargada em EN.
        const box = locale === 'pt' ? spec.label : spec.labelEn;
        const labelBox = await frameBox(page, label);
        expectBox(labelBox, box, `${spec.id} rótulo ${locale}`);
        // A peça em volta continua a de antes nos dois idiomas (o layout salvo guarda o canto dela).
        const pieceBox = await frameBox(page, page.locator(item(spec.id)));
        expectBox(pieceBox, spec.piece, `${spec.id} peça ${locale}`);
        // A borda direita do rótulo e a da peça são as do PT nos dois idiomas.
        const right = spec.label.x + spec.label.width;
        expectBox(
          { x: labelBox.x + labelBox.width, y: 0, width: 0, height: 0 },
          { x: right },
          `${spec.id} borda direita do rótulo ${locale}`
        );
        expectBox(
          { x: pieceBox.x + pieceBox.width, y: 0, width: 0, height: 0 },
          { x: right },
          `${spec.id} borda direita da peça ${locale}`
        );
        // O texto cabe na caixa do rótulo, pela direita e pela esquerda.
        const textBox = await frameBox(page, text);
        expect(textBox.x + textBox.width, spec.id).toBeLessThanOrEqual(right + TOLERANCE);
        expect(textBox.x, `${spec.id}: começo do texto em ${textBox.x}`).toBeGreaterThanOrEqual(
          box.x - TOLERANCE
        );
      }
    });
  }
});

test.describe('rótulos da Home em texto, comparados à imagem de antes (#706)', () => {
  // 2× para medir as letras com folga.
  test.use({ deviceScaleFactor: 2 });

  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'as medidas são as do quadro do desktop');
  });

  test('pt: o rótulo pinta como a imagem do Figma de antes', async ({ page }, testInfo) => {
    test.skip(
      testInfo.project.name !== 'chromium',
      'a comparação de pixels vale para a fonte renderizada no Chromium'
    );
    await openHome(page, '/');
    await settleScrollTweens(page);
    for (const spec of LABELS) {
      // O resto da colagem some para o fundo ficar liso.
      await page.evaluate((selector) => {
        let style = document.getElementById('home-labels-only-706');
        if (!style) {
          style = document.createElement('style');
          style.id = 'home-labels-only-706';
          document.head.append(style);
        }
        style.textContent = `[data-collage-editor-item]:not(${selector}) { visibility: hidden !important; }`;
      }, item(spec.id));
      const label = page.locator(`${item(spec.id)} [data-starred-label]`);
      const current = await label.screenshot();
      // A imagem de antes por cima, na mesma caixa, com o rótulo de hoje escondido.
      await label.evaluate(async (el, src) => {
        for (const child of Array.from(el.children)) {
          (child as HTMLElement).style.visibility = 'hidden';
        }
        const img = document.createElement('img');
        img.src = src;
        img.dataset.reference = 'true';
        img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
        el.append(img);
        await img.decode();
      }, referenceDataUrl(spec.reference));
      const reference = await label.screenshot();
      await label.evaluate((el) => {
        el.querySelector('[data-reference]')?.remove();
        for (const child of Array.from(el.children)) {
          (child as HTMLElement).style.visibility = '';
        }
      });

      const ink = async (png: Buffer) => {
        const { data, info } = await sharp(png)
          .greyscale()
          .raw()
          .toBuffer({ resolveWithObject: true });
        return { data, size: info.width * info.height };
      };
      const a = await ink(current);
      const b = await ink(reference);
      expect(a.size, spec.id).toBe(b.size);
      let both = 0;
      let either = 0;
      for (let i = 0; i < a.size; i++) {
        const inkA = a.data[i] < 128;
        const inkB = b.data[i] < 128;
        both += inkA && inkB ? 1 : 0;
        either += inkA || inkB ? 1 : 0;
      }
      // Sobreposição da tinta (estrela + letras): 0,92 no DESIGNER e 0,90 no ARTISTA, medidos na
      // #706; as bordas antisserrilhadas da fonte e da imagem nunca coincidem pixel a pixel. Um
      // espaçamento, um tamanho ou uma posição diferente derruba a conta: com o -5% global nas
      // linhas, no lugar do espaçamento medido, a sobreposição caiu para ~0,5.
      expect(either, spec.id).toBeGreaterThan(0);
      expect(
        both / either,
        `${spec.id}: sobreposição com a imagem de antes`
      ).toBeGreaterThanOrEqual(0.85);
    }
  });
});
