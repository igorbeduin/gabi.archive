import { expect, type Locator, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { getOnly } from './fixtures/read-route';

/**
 * Tema "Colagem" do admin (#541), sobre a estrutura da "Mesa de luz" (#378): toda tela abre com o
 * menu em três grupos, a cor da seção dela (`data-section` no `<body>`, o halo do título) e o item
 * da tela atual marcado (bold, estrela e `aria-current="page"`). Cada item do menu é um adesivo na
 * cor da sua seção. O Salvar é preto com texto branco, e as fontes são as do site, servidas pelo
 * próprio admin (Archivo Narrow e PF Pixel Script; nada de Aptos).
 */

const INK = 'rgb(26, 26, 26)';

/** Halo de cada seção = `haloColor` do menu da Home do site (`apps/web/src/lib/home-nav.ts`). */
const SECTION_COLOR = {
  archive: 'rgb(213, 211, 229)', // #d5d3e5 lilás (#702)
  colagens: 'rgb(232, 209, 230)', // #e8d1e6 rosa lavado
  branding: 'rgb(174, 144, 186)', // #ae90ba roxinho
  trabalhos: 'rgb(149, 183, 183)', // #95b7b7 verde escuro
  music: 'rgb(188, 202, 203)', // #bccacb verde clarinho (o `contato` do site)
  site: 'rgb(255, 198, 247)', // #ffc6f7 rosa (o `about` do site)
  limpeza: 'rgb(201, 201, 196)', // #c9c9c4 (neutro)
} as const;

const SCREENS: { path: string; nav: keyof typeof SECTION_COLOR }[] = [
  { path: '/admin', nav: 'archive' },
  { path: '/admin/colagens', nav: 'colagens' },
  { path: '/admin/branding', nav: 'branding' },
  { path: '/admin/trabalhos', nav: 'trabalhos' },
  { path: '/admin/music', nav: 'music' },
  { path: '/admin/site', nav: 'site' },
  { path: '/admin/limpeza', nav: 'limpeza' },
];

const GROUPS: Record<string, string[]> = {
  Conteúdo: ['Acervo', 'Colagens', 'Branding', 'Trabalhos', 'Música'],
  Página: ['Sobre e contato'],
  Manutenção: ['Limpeza'],
};

test.beforeEach(async ({ page }) => {
  await mockCatalogApi(page);
  await page.route(
    '**/api/metrics-link',
    getOnly((route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{"url":null}' })
    )
  );
});

/** Estilo computado do `::before` (o `toHaveCSS` só lê o do elemento). */
const beforeStyle = (locator: Locator, prop: string) =>
  locator.evaluate((el, name) => getComputedStyle(el, '::before').getPropertyValue(name), prop);

/** Quantos pixels da captura `png` têm exatamente a cor `rgb` (`rgb(r, g, b)`), decodificada no navegador. */
const pixelsIn = (page: Page, png: Buffer, rgb: string) =>
  page.evaluate(
    async ({ base64, rgb }) => {
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
      context.drawImage(bitmap, 0, 0);
      const [r, g, b] = (rgb.match(/\d+/g) ?? []).map(Number);
      const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === r && data[i + 1] === g && data[i + 2] === b) {
          count++;
        }
      }
      return count;
    },
    { base64: png.toString('base64'), rgb }
  );

/** Adesivo: o halo pega a `color` (a cor da seção) e o glifo é pintado em `#1a1a1a`. */
async function expectSticker(locator: Locator, color: string) {
  await expect(locator).toHaveCSS('color', color);
  await expect(locator).toHaveCSS('-webkit-text-fill-color', INK);
  const shadow = await locator.evaluate((el) => getComputedStyle(el).textShadow);
  // 16 sombras do anel + o desfoque, todas na cor da seção.
  expect(shadow.split(color).length - 1).toBe(17);
}

for (const screen of SCREENS) {
  test(`${screen.path}: cor da seção, título adesivo e menu em grupos`, async ({ page }) => {
    await page.goto(screen.path);

    const body = page.locator('body');
    await expect(body).toHaveCSS('background-color', 'rgb(242, 242, 242)');
    await expect(body).toHaveCSS('color', INK);
    await expect(body).toHaveAttribute('data-section', screen.nav);

    await expectSticker(page.locator('.board__heading h1'), SECTION_COLOR[screen.nav]);
    await expect(page.locator('.board__toolbar')).toHaveCSS('border-bottom-style', 'none');

    const nav = page.getByRole('navigation', { name: 'Painel' });
    for (const [group, items] of Object.entries(GROUPS)) {
      const list = nav.getByRole('list', { name: group });
      await expect(list).toBeVisible();
      // Explícito: o Safari tira o papel de lista do `ul` sem marcador (#403).
      await expect(list).toHaveAttribute('role', 'list');
      await expect(list.getByRole('link')).toHaveText(items);
    }

    const current = nav.locator('[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('data-nav', screen.nav);
    await expect(current).toHaveCSS('font-weight', '700');
    expect(await beforeStyle(current, 'background-image')).toContain('/images/estrela.png');
    // Só o ativo tem a estrela.
    const other = nav.locator('.admin-nav__link:not([aria-current])').first();
    expect(await beforeStyle(other, 'content')).toBe('none');
  });
}

test('cada item do menu é um adesivo na cor da sua seção (#541)', async ({ page }) => {
  await page.goto('/admin/limpeza');
  for (const [nav, color] of Object.entries(SECTION_COLOR)) {
    const label = page.locator(`[data-admin-nav] [data-nav="${nav}"] .admin-nav__label`);
    await expectSticker(label, color);
    await expect(label.locator('.admin-nav__initial')).toHaveCSS('font-family', /PF Pixel Script/);
  }
  // Métricas (escondido sem URL) usa o neutro da Limpeza.
  await expect(page.locator('[data-nav="metrics"] .admin-nav__label')).toHaveCSS(
    'color',
    SECTION_COLOR.limpeza
  );
});

test('o hover levanta o adesivo do menu 2px, menos o do item ativo (#541)', async ({ page }) => {
  await page.goto('/admin/colagens');
  const label = (nav: string) => page.locator(`[data-nav="${nav}"] .admin-nav__label`);
  // rotate(-2deg): o item ativo fica girado e parado, como no protótipo aprovado.
  const tilted = 'matrix(0.999391, -0.0348995, 0.0348995, 0.999391, 0, 0)';
  await page.locator('[data-nav="branding"]').hover();
  await expect(label('branding')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, -2)');
  await page.locator('[data-nav="colagens"]').hover();
  await expect(label('colagens')).toHaveCSS('transform', tilted);
});

test('em cores forçadas o glifo do adesivo segue a cor do sistema (#541)', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/admin/colagens');
  // Fora das cores forçadas o glifo é pintado em `INK`; nelas, a regra o devolve à `currentColor`.
  // O Chromium resolve a `currentColor` do `-webkit-text-fill-color` computado pela `color`
  // declarada (a da seção), e não pela forçada, mas pinta o glifo com a forçada (medido em
  // 19/11/2026). Por isso o teste confere as duas coisas: a regra vale (o preenchimento é a cor
  // declarada, não `INK`) e os pixels do glifo saem na `color` computada, a do sistema.
  for (const [sticker, declared] of [
    [page.locator('[data-nav="archive"] .admin-nav__label'), SECTION_COLOR.archive],
    [page.locator('h1'), SECTION_COLOR.colagens],
  ] as const) {
    await expect(sticker).toHaveCSS('text-shadow', 'none');
    await expect(sticker).toHaveCSS('-webkit-text-fill-color', declared);
    const color = await sticker.evaluate((el) => getComputedStyle(el).color);
    expect(color).not.toBe(declared);
    expect(await pixelsIn(page, await sticker.screenshot(), color)).toBeGreaterThan(20);
  }
});

test('o texto do "Enviar faixa" (um <label>) fica no meio da pílula (#541)', async ({ page }) => {
  await page.goto('/admin/music');
  const upload = page.locator('label.board__upload');
  await expect(upload).toBeVisible();
  // Centro vertical do texto (as linhas do Range) contra o da pílula, com 2px de folga.
  const offset = await upload.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return text.top + text.height / 2 - (box.top + box.height / 2);
  });
  expect(Math.abs(offset)).toBeLessThanOrEqual(2);
});

test('os itens do menu ficam a 6px um do outro, como no protótipo (#541)', async ({ page }) => {
  await page.goto('/admin');
  await expect(page.locator('.admin-nav__list').first()).toHaveCSS('row-gap', '6px');
});

test('a marca é o logo "Gabi" de pérolas com o nome "gabi.archive"', async ({ page }) => {
  await page.goto('/admin');
  const brand = page.locator('.admin-nav__brand');
  await expect(brand).toHaveAccessibleName('gabi.archive');
  const logo = brand.locator('img');
  await expect(logo).toHaveAttribute('alt', '');
  await expect(logo).toHaveCSS('width', '132px');
  await expect
    .poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0);
});

test('o Salvar é preto com texto branco e a estrela rosa fora do nome (#541)', async ({ page }) => {
  await page.goto('/admin');
  const save = page.locator('.board__btn--primary[data-action="save"]');
  await expect(save).toHaveCSS('background-color', 'rgb(10, 10, 10)');
  await expect(save).toHaveCSS('color', 'rgb(255, 255, 255)');
  await expect(save).toHaveAccessibleName('Salvar');
  expect(await beforeStyle(save, 'color')).toBe('rgb(232, 82, 138)');
  const box = await save.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test('as fontes são a Archivo Narrow e a PF Pixel Script do próprio admin, sem Aptos', async ({
  page,
}) => {
  const fontRequests: string[] = [];
  page.on('request', (request) => {
    if (request.resourceType() === 'font') {
      fontRequests.push(request.url());
    }
  });
  await page.goto('/admin');
  await expect(page.locator('body')).toHaveCSS('font-family', /^"?Archivo Narrow/);
  await expect(page.locator('.board__heading h1')).toHaveCSS('font-family', /^"?Archivo Narrow/);

  const loaded = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts]
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family.replace(/"/g, ''));
  });
  expect(loaded).toContain('Archivo Narrow');
  expect(loaded).toContain('PF Pixel Script');

  const origin = new URL(page.url()).origin;
  const paths = fontRequests.map((url) => url.replace(origin, ''));
  expect(paths).toContain('/fonts/archivo-narrow-latin-wght-normal.woff2');
  expect(paths).toContain('/fonts/pfpixelscript.woff2');
  // Nada de Aptos e nada de fonte de fora: tudo do próprio admin.
  expect(paths.filter((path) => /aptos/i.test(path))).toEqual([]);
  expect(paths.filter((path) => !path.startsWith('/fonts/'))).toEqual([]);
});

async function openFirstPiece(page: Page) {
  await page.goto('/admin');
  await page.locator('[data-list] tr[data-item]').first().locator('td').nth(3).click();
  const dialog = page.locator('[data-piece-dialog]');
  await expect(dialog).toBeVisible();
  return dialog;
}

test('o modal é uma folha com a fita adesiva na cor da seção (#541)', async ({ page }) => {
  const dialog = await openFirstPiece(page);
  await expect(dialog).toHaveCSS('overflow', 'visible');
  await expect(dialog.locator('.admin-dialog__body')).toHaveCSS('overflow-y', 'auto');
  expect(await beforeStyle(dialog, 'pointer-events')).toBe('none');
  expect(await beforeStyle(dialog, 'width')).toBe('120px');
  // 70% do azul do Acervo sobre transparente.
  const tape = await beforeStyle(dialog, 'background-color');
  expect(tape).toMatch(/0\.7\)$/);
  // A linha aberta: a cor da seção misturada à folha, não o branco.
  const selected = page.locator('[data-list] tr.is-selected');
  await expect(selected).toHaveCount(1);
  await expect(selected).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(selected).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
});

test('"Ver site" fica no pé do menu e abre em nova aba', async ({ page }) => {
  await page.goto('/admin');
  const site = page.locator('[data-admin-nav] [data-nav="public"]');
  await expect(site).toHaveAccessibleName('Ver site (abre em nova aba)');
  await expect(site).toHaveAttribute('target', '_blank');
  await expect(site).toHaveCSS('color', 'rgb(163, 19, 77)');
  await expect(site.locator('svg[aria-hidden="true"]')).toHaveCount(1);
});
