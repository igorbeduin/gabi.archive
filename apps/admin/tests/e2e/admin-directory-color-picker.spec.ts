import { expect, type Page, type Route, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { colorPng } from './fixtures/color-png';
import { fulfillTinyImage, getOnly } from './fixtures/read-route';

/**
 * #764 — seletor de cor da fonte no modal do projeto: a prévia grande mostra a mídia de hover com o
 * título na cor escolhida; o contraste é medido contra a região atrás do título e avisa abaixo de
 * AA sem bloquear; o conta-gotas pega a cor de um pixel pelo canvas da prévia (a alternativa à
 * `EyeDropper` API, aqui desligada); salvar e reabrir mantém o hex.
 *
 * A mídia do hover é um PNG 20 × 20 com a metade de cima #336699 e a de baixo branca, servido com
 * CORS (o R2 manda o cabeçalho quando a requisição traz `Origin`). Na prévia 16:10 com `cover`, o
 * título fica embaixo, sobre o branco. A do Langart é dividida na vertical (branca à esquerda,
 * preta à direita): o título curto fica todo sobre o branco, e só o retângulo do texto conta.
 */

const TOP = [0x33, 0x66, 0x99] as const;
const BOTTOM = [0xff, 0xff, 0xff] as const;
const HALVES = colorPng(20, 20, (_x, y) => (y < 10 ? TOP : BOTTOM));
const SIDES = colorPng(20, 20, (x) => (x < 10 ? BOTTOM : ([0, 0, 0] as const)));
const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
type Listing = { items: Record<string, { textColor?: unknown }> };

const dialog = (page: Page) => page.locator('[data-project-dialog]');
const hexField = (page: Page) => dialog(page).locator('[data-field="text-color"]');
const picker = (page: Page) => dialog(page).locator('[data-field="text-color-picker"]');
const sample = (page: Page) => dialog(page).locator('[data-text-sample]');
const stage = (page: Page) => dialog(page).locator('[data-color-stage]');
const contrast = (page: Page) => dialog(page).locator('[data-contrast]');
const live = (page: Page) => dialog(page).locator('[data-contrast-live]');
const hint = (page: Page) => dialog(page).locator('[data-pick-hint]');

/**
 * Pedido de leitura de pixels (`<img crossorigin>`), e não o `<img>` comum da miniatura. O Chromium
 * não mostra o `sec-fetch-mode` à interceptação do Playwright; o modo `cors` é o que traz `Origin`
 * num GET de imagem (é por ele que o R2 decide mandar o CORS, #40).
 */
async function isCorsMode(route: Route): Promise<boolean> {
  return (await route.request().headerValue('origin')) !== null;
}

const fulfillPng = (route: Route, body: Buffer) =>
  route.fulfill({
    status: 200,
    contentType: 'image/png',
    headers: { 'Access-Control-Allow-Origin': '*' },
    body,
  });

async function open(page: Page, title: string) {
  await page
    .locator('[data-list] tr[data-item]', { hasText: title })
    .locator('[data-action="select"]')
    .click();
  await expect(dialog(page).locator('[data-dialog-title]')).toHaveText(title);
}

test.beforeEach(async ({ page }) => {
  // Sem a `EyeDropper` API (Firefox, Safari): o conta-gotas é o clique na prévia.
  await page.addInitScript(() => {
    delete (window as { EyeDropper?: unknown }).EyeDropper;
  });
  await mockCatalogApi(page);
  await page.route(/\/hover\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, fulfillTinyImage);
  await page.route(
    /\/hover\/catarine-camargo\.jpg(\?.*)?$/,
    getOnly((route) => fulfillPng(route, HALVES))
  );
  await page.route(
    /\/hover\/langart\.jpg(\?.*)?$/,
    getOnly((route) => fulfillPng(route, SIDES))
  );
});

test('prévia, contraste ao vivo, conta-gotas pelo canvas e o hex salvo (#764)', async ({
  page,
}) => {
  const listings: Record<string, Listing> = {};
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route('**/api/showcase/*', (route) => route.fulfill(ok));
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
      listings[name] = route.request().postDataJSON();
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  await page.goto('/admin/branding');
  await open(page, 'Catarine Camargo');

  // A prévia grande traz a mídia de hover e o título na cor do case.
  await expect(stage(page).locator('img.color-picker__media')).toBeVisible();
  await expect(sample(page)).toHaveCSS('color', 'rgb(255, 209, 102)');
  // A mídia é `aria-hidden`: o estado da prévia vai num texto escondido da tela, fora dela.
  await expect(dialog(page).locator('[data-stage-state]')).toHaveText(
    'Prévia: fundo de hover carregado.'
  );
  // #ffd166 sobre o branco: 1,4:1, abaixo de AA, com o aviso e sem bloquear.
  await expect(contrast(page)).toHaveText(/^Contraste 1,4:1, abaixo de AA \(4,5:1\)/);
  await expect(contrast(page)).toHaveClass(/is-low/);
  // Abrir o modal não anuncia: a região viva (escondida) só fala quando a cor muda.
  await expect(live(page)).toHaveAttribute('aria-live', 'polite');
  await expect(live(page)).toHaveText('');

  // Trocar a cor pelo seletor atualiza a prévia e o contraste na hora.
  await picker(page).fill('#000000');
  await expect(sample(page)).toHaveCSS('color', 'rgb(0, 0, 0)');
  await expect(contrast(page)).toHaveText('Contraste 21,0:1, passa AA (4,5:1).');
  await expect(contrast(page)).not.toHaveClass(/is-low/);
  // O anúncio vem depois da espera, com o mesmo texto.
  await expect(live(page)).toHaveText('Contraste 21,0:1, passa AA (4,5:1).');
  // E pelo hex.
  await hexField(page).fill('#777777');
  await expect(contrast(page)).toHaveText(/^Contraste 4,4:1, abaixo de AA/);

  // Conta-gotas pelo canvas: sem `EyeDropper`, o botão some e a dica manda clicar na prévia.
  await expect(dialog(page).locator('[data-action="eyedropper"]')).toBeHidden();
  await expect(hint(page)).toHaveText('Clique na prévia para pegar a cor de um ponto da imagem.');
  const box = await stage(page).boundingBox();
  if (!box) {
    throw new Error('prévia sem caixa');
  }
  // Um ponto na metade de cima (a azul), longe do título.
  await stage(page).click({ position: { x: box.width * 0.75, y: box.height * 0.25 } });
  await expect(hexField(page)).toHaveValue('#336699');
  await expect(picker(page)).toHaveValue('#336699');
  await expect(sample(page)).toHaveCSS('color', 'rgb(51, 102, 153)');
  // #336699 sobre o branco: 5,99:1, que aparece cortado em 5,9.
  await expect(contrast(page)).toHaveText('Contraste 5,9:1, passa AA (4,5:1).');

  // Sem cor: o halo, sem medida.
  await hexField(page).fill('');
  await expect(contrast(page)).toHaveText(/^Sem cor: letra preta com halo branco/);
  await hexField(page).fill('#336699');

  await page.getByRole('button', { name: 'Concluir' }).click();
  await page.locator('[data-action="save"]').click();
  await expect(page.locator('[data-toast]')).toContainText('Salvo no R2');
  expect(listings.branding.items['catarine-camargo'].textColor).toBe('#336699');

  // Reabrir mantém o hex, e a prévia volta a medir.
  await open(page, 'Catarine Camargo');
  await expect(hexField(page)).toHaveValue('#336699');
  await expect(contrast(page)).toHaveText('Contraste 5,9:1, passa AA (4,5:1).');
});

test('mede só o retângulo do título e acompanha o Título PT (#764)', async ({ page }) => {
  await page.goto('/admin/branding');
  await open(page, 'Langart');
  await hexField(page).fill('#1a1a1a');
  // "Langart" fica todo sobre a metade branca: #1a1a1a sobre o branco é 17,4:1. Medindo a largura
  // toda da prévia (metade preta), daria cerca de 9,1:1.
  await expect(contrast(page)).toHaveText('Contraste 17,4:1, passa AA (4,5:1).');

  // Um título longo passa por cima da metade preta: a amostra mostra o título novo e a medida cai.
  const longTitle = 'Langart Langart Langart Langart';
  await dialog(page).locator('[data-field="title"]').fill(longTitle);
  await expect(sample(page)).toHaveText(longTitle);
  await expect(contrast(page)).not.toHaveText('Contraste 17,4:1, passa AA (4,5:1).');
  await expect(contrast(page)).toHaveText(/^Contraste \d/);
});

test('fundo dividido: a média passa AA, mas o pior trecho avisa, sem bloquear (#766)', async ({
  page,
}) => {
  await page.goto('/admin/branding');
  await open(page, 'Langart');
  await hexField(page).fill('#1a1a1a');
  // Fundo uniforme atrás do título ("Langart" todo sobre o branco): nenhum aviso a mais.
  await expect(contrast(page)).toHaveText('Contraste 17,4:1, passa AA (4,5:1).');
  await expect(contrast(page)).not.toHaveClass(/is-low/);

  // O título longo cruza a metade preta: a média ainda passa AA, mas o trecho sobre o preto fica
  // em 1,2:1 (#1a1a1a sobre o preto), e a tela diz isso.
  await dialog(page).locator('[data-field="title"]').fill('Langart Langart Langart Langart');
  await expect(contrast(page)).toHaveText(
    /^Contraste (\d+),\d:1 pela média, mas um trecho do título fica em 1,2:1, abaixo de AA \(4,5:1\): esse trecho pode ficar difícil de ler\. Dá para salvar assim\.$/
  );
  const average = Number(
    ((await contrast(page).textContent()) ?? '')
      .match(/^Contraste (\d+,\d):1/)?.[1]
      .replace(',', '.')
  );
  expect(average).toBeGreaterThanOrEqual(4.5);
  await expect(contrast(page)).toHaveClass(/is-low/);

  // Só informativo: o salvamento não é bloqueado.
  await page.getByRole('button', { name: 'Concluir' }).click();
  await expect(page.locator('[data-action="save"]')).toBeEnabled();
});

test('mudar a cor antes da mídia carregar continua em "Medindo o contraste…" (#764)', async ({
  page,
}) => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    /\/hover\/catarine-camargo\.jpg(\?.*)?$/,
    getOnly(async (route) => {
      await held;
      await fulfillPng(route, HALVES);
    })
  );
  await page.goto('/admin/branding');
  await open(page, 'Catarine Camargo');
  await expect(contrast(page)).toHaveText('Medindo o contraste…');
  await hexField(page).fill('#000000');
  await expect(sample(page)).toHaveCSS('color', 'rgb(0, 0, 0)');
  await expect(contrast(page)).toHaveText('Medindo o contraste…');
  release();
  await expect(contrast(page)).toHaveText('Contraste 21,0:1, passa AA (4,5:1).');
});

test('CORS (#40): a cópia sem CORS falha e a variante ?cors=1 é lida (#764)', async ({ page }) => {
  const corsUrls: string[] = [];
  await page.route(
    /\/hover\/catarine-camargo\.jpg(\?.*)?$/,
    getOnly(async (route) => {
      if (await isCorsMode(route)) {
        corsUrls.push(route.request().url());
        if (!route.request().url().includes('cors=1')) {
          await route.abort();
          return;
        }
      }
      await fulfillPng(route, HALVES);
    })
  );
  await page.goto('/admin/branding');
  await open(page, 'Catarine Camargo');
  await expect(contrast(page)).toHaveText(/^Contraste 1,4:1/);
  await expect(stage(page)).toHaveClass(/is-pickable/);
  expect(corsUrls.some((url) => url.includes('cors=1'))).toBe(true);
  expect(corsUrls.some((url) => !url.includes('cors=1'))).toBe(true);
});

test('sem CORS nas duas tentativas: a prévia aparece, o conta-gotas some com aviso (#764)', async ({
  page,
}) => {
  await page.route(
    /\/hover\/catarine-camargo\.jpg(\?.*)?$/,
    getOnly(async (route) => {
      if (await isCorsMode(route)) {
        await route.abort();
        return;
      }
      await fulfillPng(route, HALVES);
    })
  );
  await page.goto('/admin/branding');
  await open(page, 'Catarine Camargo');
  await expect(stage(page).locator('img.color-picker__media')).toBeVisible();
  await expect(hint(page)).toHaveText(
    'Clique na prévia indisponível: a mídia não liberou a leitura dos pixels. O contraste também não é medido.'
  );
  await hexField(page).fill('#123456');
  await expect(sample(page)).toHaveCSS('color', 'rgb(18, 52, 86)');
  await expect(contrast(page)).toHaveText(
    'Contraste indisponível: não foi possível ler a mídia de hover.'
  );
  await expect(stage(page)).not.toHaveClass(/is-pickable/);
});

test('mídia que não carrega: a prévia grande diz "Falha ao carregar" (#764)', async ({ page }) => {
  await page.route(
    /\/hover\/catarine-camargo\.jpg(\?.*)?$/,
    getOnly((route) => route.abort())
  );
  await page.goto('/admin/branding');
  await open(page, 'Catarine Camargo');
  await expect(stage(page).locator('.board__media-empty')).toHaveText('Falha ao carregar');
  await expect(dialog(page).locator('[data-stage-state]')).toHaveText(
    'Prévia: falha ao carregar o fundo de hover.'
  );
  await expect(stage(page).locator('.color-picker__media')).toHaveCount(0);
  await expect(contrast(page)).toHaveText(
    'Contraste indisponível: não foi possível ler a mídia de hover.'
  );
  // Sem miniatura no topo: o envio do fundo continua, embaixo da prévia.
  await expect(dialog(page).locator('[data-preview]')).toHaveCount(0);
  await expect(dialog(page).getByLabel('Trocar fundo de hover')).toBeVisible();
});
