import { readFileSync } from 'node:fs';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { documentVersion } from '../../src/lib/document-version';

/**
 * #770 — seção "Brilhinhos" no `/admin/site`, perto das cores do menu: cores (uma ou mais, com o
 * preset "Prata"), tamanho e mistura, com a prévia ao vivo ao lado. A prévia tem uma amostra parada
 * de 8 estrelas na ordem em que nascem (com a mistura padrão, a 4ª e a 8ª grandes), no meio da
 * faixa de tamanho, e o rastro do site ao passar o mouse. O save grava o campo `sparkles` do
 * `site.json`; fora da regra, é recusado. O "R2" é o fixture do banco.
 */

const site = JSON.parse(
  readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
);
const ABOUT = '#ffc6f7';
/** O rosa misturado (`DEFAULT_SPARKLES`) e o prata (`SILVER_SPARKLE_COLORS`) da #770, por extenso. */
const DEFAULT_SPARKLES = { gradient: false, radius: 3, mix: true, mixEvery: 4, mixScale: 2.5 };
const SILVER_SPARKLE_COLORS = ['#f7f9fb', '#b9c0c9', '#6e7681'];

type Puts = Record<string, unknown>[];

async function mockSiteApi(page: Page, stored: Record<string, unknown>): Promise<Puts> {
  const puts: Puts = [];
  await page.route('**/api/config/site', async (route) => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const body = request.postDataJSON() as Record<string, unknown>;
      puts.push(body);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ success: true, version: await documentVersion(body) }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(stored),
    });
  });
  return puts;
}

/**
 * Um pixel da amostra parada da prévia: a cor no centro da estrela `index` (de 1), deslocado `dx` px
 * CSS para a direita, na direção da ponta. `null` = transparente.
 */
function samplePixel(canvas: Locator, index: number, dx = 0) {
  return canvas.evaluate(
    (el, [i, offset]) => {
      const c = el as HTMLCanvasElement;
      const ctx = c.getContext('2d');
      const rect = c.getBoundingClientRect();
      const scale = c.width / rect.width;
      // O centro como a prévia o calcula (`sampleStarCenter`, em px inteiros).
      const x = Math.floor((Math.round((rect.width * (i - 0.5)) / 8) + offset) * scale);
      const y = Math.floor(Math.round(rect.height * 0.72) * scale);
      const [r, g, b, a] = ctx?.getImageData(x, y, 1, 1).data ?? [0, 0, 0, 0];
      if (a < 200) {
        return null;
      }
      return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    },
    [index, dx] as const
  );
}

test.describe('Brilhinhos em /admin/site (#770)', () => {
  test('mostra o rosa misturado sem configuração, a prévia reage e o save grava o campo', async ({
    page,
  }) => {
    const puts = await mockSiteApi(page, site);
    await page.goto('/admin/site');
    const card = page.locator('section[data-section="sparkles"]');
    await expect(card.locator('h2')).toHaveText('Brilhinhos');
    // Logo depois das cores do menu.
    await expect(
      page.locator('section[data-section="colors"] + section[data-section="sparkles"]')
    ).toHaveCount(1);
    await expect(card.getByRole('button', { name: 'Rosa do About' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(card.locator('[data-sparkles-summary]')).toHaveText(
      'Pequenas de 3 a 6 px; a cada 4 estrelas, a 4ª sai 2,5× maior (7,5 a 15 px).'
    );
    await expect(card.getByRole('button', { name: 'Usar o padrão' })).toBeDisabled();

    // A amostra: estrelas no rosa do About, a 4ª e a 8ª grandes (raio 11,25 px no meio da faixa;
    // as pequenas, 4,5 px: a 6 px do centro só a grande tem cor).
    const sample = card.locator('[data-sparkles-sample]');
    await expect.poll(() => samplePixel(sample, 1)).toBe(ABOUT);
    expect(await samplePixel(sample, 3, 6)).toBeNull();
    expect(await samplePixel(sample, 4, 6)).toBe(ABOUT);
    expect(await samplePixel(sample, 8, 6)).toBe(ABOUT);

    // Cor nova pelo hex: a amostra acompanha na hora.
    const hex = card.getByLabel('Hex da cor 1', { exact: true });
    await hex.fill('#4A7FD0');
    await expect.poll(() => samplePixel(sample, 1)).toBe('#4a7fd0');
    await expect(card.getByLabel('Cor 1 dos brilhinhos', { exact: true })).toHaveValue('#4a7fd0');

    // Tamanho maior: a pequena passa a ter cor a 5 px do centro (raio 9; antes, 4,5).
    expect(await samplePixel(sample, 3, 5)).toBeNull();
    await card.getByLabel(/Tamanho das pequenas/).fill('6');
    await expect.poll(() => samplePixel(sample, 3, 5)).toBe('#4a7fd0');
    await expect(card.locator('[data-sparkles-summary]')).toHaveText(
      'Pequenas de 6 a 12 px; a cada 4 estrelas, a 4ª sai 2,5× maior (15 a 30 px).'
    );

    // O rastro da prévia: passar o mouse no quadro desenha estrelas.
    const preview = card.locator('[data-sparkles-preview]');
    const box = await preview.boundingBox();
    expect(box).toBeTruthy();
    const b = box as { x: number; y: number; width: number; height: number };
    for (let i = 0; i < 8; i++) {
      await page.mouse.move(b.x + 20 + i * 25, b.y + 40 + (i % 2) * 15);
    }
    await expect
      .poll(() =>
        card.locator('[data-sparkles-trail]').evaluate((el) => {
          const c = el as HTMLCanvasElement;
          const data = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? [];
          let visible = 0;
          for (let i = 3; i < data.length; i += 4) {
            visible += data[i] > 64 ? 1 : 0;
          }
          return visible;
        })
      )
      .toBeGreaterThan(0);

    const save = page.locator('[data-action="save"]');
    await expect(save).toHaveText('Salvar 1 alteração');
    await save.click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts).toHaveLength(1);
    expect(puts[0]?.sparkles).toEqual({ ...DEFAULT_SPARKLES, colors: ['#4a7fd0'], radius: 6 });

    // "Usar o padrão" tira o campo do documento.
    await card.getByRole('button', { name: 'Usar o padrão' }).click();
    await expect.poll(() => samplePixel(sample, 1)).toBe(ABOUT);
    await save.click();
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]).not.toHaveProperty('sparkles');
  });

  test('lê a configuração salva, aplica o Prata e a mistura, e recusa salvar fora da regra', async ({
    page,
  }) => {
    const stored = {
      ...site,
      sparkles: {
        colors: ['#a8d8ea', '#4a7fd0'],
        gradient: false,
        radius: 4,
        mix: false,
        mixEvery: 3,
        mixScale: 2,
      },
    };
    const puts = await mockSiteApi(page, stored);
    await page.goto('/admin/site');
    const card = page.locator('section[data-section="sparkles"]');
    await expect(card.getByLabel('Hex da cor 1', { exact: true })).toHaveValue('#a8d8ea');
    await expect(card.getByLabel('Hex da cor 2', { exact: true })).toHaveValue('#4a7fd0');
    await expect(card.getByLabel('Misturar tamanhos')).not.toBeChecked();
    await expect(card.getByLabel(/Uma grande a cada/)).toBeDisabled();
    // A amostra passa pelas cores em sequência.
    const sample = card.locator('[data-sparkles-sample]');
    await expect.poll(() => samplePixel(sample, 1)).toBe('#a8d8ea');
    expect(await samplePixel(sample, 2)).toBe('#4a7fd0');

    // Mistura ligada: 1 grande a cada 3, 2× (a 3ª grande, a 4ª não).
    await card.getByLabel('Misturar tamanhos').check();
    await expect(card.getByLabel(/Uma grande a cada/)).toBeEnabled();
    await expect(card.getByLabel('Misturar tamanhos')).toBeFocused();
    await expect.poll(() => samplePixel(sample, 3, 8)).toBe('#a8d8ea');
    expect(await samplePixel(sample, 4, 8)).toBeNull();

    // O Prata: as três cores do gradiente, ligado.
    await card.getByRole('button', { name: 'Prata' }).click();
    await expect(card.getByRole('button', { name: 'Prata' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(card.getByLabel('Hex da cor 3', { exact: true })).toHaveValue(
      SILVER_SPARKLE_COLORS[2] as string
    );
    await expect(card.getByLabel(/Gradiente/)).toBeChecked();
    // Editar uma cor do Prata tira o Prata de pressionado, sem redesenhar; voltar a cor o devolve.
    const silver = card.getByRole('button', { name: 'Prata' });
    await card.getByLabel('Hex da cor 1', { exact: true }).fill('#000000');
    await expect(silver).toHaveAttribute('aria-pressed', 'false');
    await card.getByLabel('Hex da cor 1', { exact: true }).fill(SILVER_SPARKLE_COLORS[0] as string);
    await expect(silver).toHaveAttribute('aria-pressed', 'true');

    // Fora da regra: o aviso ao lado do campo e o save é recusado com a mesma mensagem da Function.
    await card.getByLabel(/Quantas vezes maior/).fill('9');
    const message = 'Brilhinhos: "Quantas vezes maior" precisa ficar entre 1,5 e 4.';
    await expect(card.locator('[data-sparkles-error="mixScale"]')).toHaveText(message);
    await page.locator('[data-action="save"]').click();
    await expect(page.locator('[data-toast]')).toContainText(message);
    expect(puts).toHaveLength(0);

    await card.getByLabel(/Quantas vezes maior/).fill('3');
    await page.locator('[data-action="save"]').click();
    await expect.poll(() => puts.length).toBe(1);
    expect(puts[0]?.sparkles).toEqual({
      colors: [...SILVER_SPARKLE_COLORS],
      gradient: true,
      radius: 4,
      mix: true,
      mixEvery: 3,
      mixScale: 3,
    });
  });

  test('aceita o tamanho de 1 px e salva; abaixo de 1 recusa com a mensagem (#848)', async ({
    page,
  }) => {
    const puts = await mockSiteApi(page, site);
    await page.goto('/admin/site');
    const card = page.locator('section[data-section="sparkles"]');
    const size = card.getByLabel(/Tamanho das pequenas/);
    await expect(size).toHaveAttribute('min', '1');
    await expect(card.getByText('Tamanho das pequenas (px), de 1 a 10')).toBeVisible();

    // Abaixo de 1: o aviso ao lado do campo e o save recusado com a mesma mensagem da Function.
    await size.fill('0.5');
    const message = 'Brilhinhos: o tamanho das pequenas precisa ficar entre 1 e 10 px.';
    await expect(card.locator('[data-sparkles-error="radius"]')).toHaveText(message);
    const save = page.locator('[data-action="save"]');
    await save.click();
    await expect(page.locator('[data-toast]')).toContainText(message);
    expect(puts).toHaveLength(0);

    await size.fill('1');
    await expect(card.locator('[data-sparkles-summary]')).toHaveText(
      'Pequenas de 1 a 2 px; a cada 4 estrelas, a 4ª sai 2,5× maior (2,5 a 5 px).'
    );
    await save.click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts).toHaveLength(1);
    expect(puts[0]?.sparkles).toEqual({ ...DEFAULT_SPARKLES, radius: 1 });
  });

  test('duas cores com gradiente: a prévia e o save funcionam; o aviso do tamanho fica ao lado dele (#850)', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    const puts = await mockSiteApi(page, site);
    await page.goto('/admin/site');
    const card = page.locator('section[data-section="sparkles"]');
    const size = card.getByLabel(/Tamanho das pequenas/);
    const sizeError = card.locator('[data-sparkles-error="radius"]');
    const colorsError = card.locator('[data-sparkles-error="colors"]');
    const summary = card.locator('[data-sparkles-summary]');
    const save = page.locator('[data-action="save"]');

    // A reprodução da gravação de 10/12/2026: cor 1 #e8d1e6, "Adicionar cor", um roxo na cor 2 e o
    // gradiente.
    await card.getByLabel('Hex da cor 1', { exact: true }).fill('#e8d1e6');
    await card.getByRole('button', { name: 'Adicionar cor' }).click();
    await card.getByLabel('Cor 2 dos brilhinhos', { exact: true }).fill('#9b59b6');
    await card.getByLabel(/Gradiente/).check();
    await expect(card.getByLabel('Hex da cor 2', { exact: true })).toHaveValue('#9b59b6');
    await expect(card.locator('[data-sparkles-error]')).toHaveText(['', '', '', '']);
    // A prévia em gradiente: na grande (a 4ª), a ponta da esquerda puxa para a cor 1 e a da direita
    // para a cor 2; numa cor só, as duas pontas seriam iguais.
    const sample = card.locator('[data-sparkles-sample]');
    await expect.poll(() => samplePixel(sample, 4, 6)).not.toBeNull();
    const left = await samplePixel(sample, 4, -6);
    expect(left).not.toBeNull();
    expect(left).not.toBe(await samplePixel(sample, 4, 6));

    // Com o tamanho de 1 px da gravação (#848), sem aviso, e o save grava as duas cores.
    await size.fill('1');
    await expect(card.locator('[data-sparkles-error]')).toHaveText(['', '', '', '']);
    await expect(summary).toHaveText(
      'Pequenas de 1 a 2 px; a cada 4 estrelas, a 4ª sai 2,5× maior (2,5 a 5 px).'
    );
    await save.click();
    await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
    expect(puts).toHaveLength(1);
    expect(puts[0]?.sparkles).toEqual({
      ...DEFAULT_SPARKLES,
      colors: ['#e8d1e6', '#9b59b6'],
      gradient: true,
      radius: 1,
    });

    // Tamanho fora da regra e depois mais uma cor: o aviso continua ao lado do tamanho, não das
    // cores, e o campo do tamanho fica marcado.
    await size.fill('0.5');
    const message = 'Brilhinhos: o tamanho das pequenas precisa ficar entre 1 e 10 px.';
    await expect(sizeError).toHaveText(message);
    await expect(size).toHaveAttribute('aria-invalid', 'true');
    await card.getByRole('button', { name: 'Adicionar cor' }).click();
    await expect(sizeError).toHaveText(message);
    await expect(sizeError).toBeVisible();
    await expect(colorsError).toHaveText('');
    await expect(colorsError).toBeHidden();
    await expect(summary).toHaveText('');
    await save.click();
    await expect(page.locator('[data-toast]')).toContainText(message);
    expect(puts).toHaveLength(1);

    // Corrigido o tamanho, o aviso some e o save passa.
    await size.fill('1');
    await expect(sizeError).toHaveText('');
    await expect(size).not.toHaveAttribute('aria-invalid');
    await save.click();
    await expect.poll(() => puts.length).toBe(2);
    expect(puts[1]?.sparkles).toMatchObject({
      colors: ['#e8d1e6', '#9b59b6', '#9b59b6'],
      gradient: true,
      radius: 1,
    });
    expect(errors).toEqual([]);
  });
});
