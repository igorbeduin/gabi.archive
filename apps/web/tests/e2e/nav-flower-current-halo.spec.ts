import { expect, type Page, test } from './fixtures/test';

/**
 * #711: no About, com o menu da flor aberto em linha, o item atual "About me" fica 120% maior
 * (#628) e o halo dele tem a cor do fundo (rosa). Ele cobria a pétala direita da flor e cortava um
 * pedaço dela. A decisão do dono foi só afastar mais o "About me" da flor quando ele é o atual
 * (`$nav-drawer-current-first-offset`), sem mexer no empilhamento nem nos outros itens.
 *
 * Como o halo tem a cor do fundo, ele não se vê sozinho: o teste pinta o halo do item atual de
 * verde puro e esconde a letra, acha por linha o pixel verde mais à esquerda e compara com o pixel
 * opaco mais à direita da flor na mesma linha (lido da própria imagem da flor, com o `transform`
 * do hover). Nenhuma linha pode ter verde antes do fim da flor.
 *
 * A flor fica no hover (scale 1.1), como logo depois do clique que abre o menu: é o pior caso.
 * Em 1024 px o menu é coluna (até `$nav-drawer-row-min`): o "About me" fica no topo, à direita da
 * flor, sem o afastamento, e o caso prova que lá a flor também não é coberta.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

/** Borda direita opaca da flor por linha da tela (px CSS), já com o `transform` do hover. */
function flowerRightByRow(page: Page) {
  return page.evaluate(async () => {
    const img = document.querySelector<HTMLImageElement>('.nav-trigger__icon');
    if (!img) {
      throw new Error('sem a flor');
    }
    await img.decode();
    const box = img.getBoundingClientRect();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(box.width);
    canvas.height = Math.round(box.height);
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('sem contexto 2d');
    }
    // A WebP é 120 × 107 numa caixa quadrada com `object-fit: contain`: desenha no retângulo do
    // conteúdo, centrado, e não esticada na caixa inteira.
    const scale = Math.min(canvas.width / img.naturalWidth, canvas.height / img.naturalHeight);
    const width = img.naturalWidth * scale;
    const height = img.naturalHeight * scale;
    context.drawImage(img, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const rows: Record<number, number> = {};
    for (let y = 0; y < canvas.height; y++) {
      for (let x = canvas.width - 1; x >= 0; x--) {
        if (data[(y * canvas.width + x) * 4 + 3] > 20) {
          const row = Math.round(box.top + (y * box.height) / canvas.height);
          rows[row] = Math.max(rows[row] ?? 0, box.left + ((x + 1) * box.width) / canvas.width);
          break;
        }
      }
    }
    return rows;
  });
}

/** Pixel verde mais à esquerda por linha, no recorte do canto da flor. */
async function haloLeftByRow(page: Page) {
  const png = await page.screenshot({
    clip: { x: 0, y: 0, width: 400, height: 260 },
    scale: 'css',
  });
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
    const rows: Record<number, number> = {};
    for (let y = 0; y < bitmap.height; y++) {
      for (let x = 0; x < bitmap.width; x++) {
        const i = (y * bitmap.width + x) * 4;
        if (data[i + 1] > 200 && data[i] < 80 && data[i + 2] < 80) {
          rows[y] = x;
          break;
        }
      }
    }
    return rows;
  }, png.toString('base64'));
}

for (const path of ['/about', '/en/about']) {
  for (const viewport of [
    { width: 1024, height: 768, column: true },
    { width: 1181, height: 720 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`${path}, ${viewport.width} × ${viewport.height}: o halo do item atual não cobre a flor (#711)`, async ({
      page,
      isMobile,
    }) => {
      test.skip(isMobile, 'menu em linha, no desktop');
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      await page.locator('#nav-trigger').click();
      const drawer = page.locator('#nav-drawer');
      await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
      await expect(page.locator('.nav-drawer__list')).toHaveCSS(
        'flex-direction',
        'column' in viewport ? 'column' : 'row'
      );
      const current = page.locator('.nav-drawer__link--current');
      await expect(current).toHaveAttribute('data-nav-href', '/about');
      await expect(current).toHaveCSS('transform', /matrix\(1\.2, 0, 0, 1\.2/);

      // A flor no hover, como logo depois do clique.
      await page.locator('#nav-trigger').hover();
      await expect(page.locator('#nav-trigger')).toHaveCSS('transform', /matrix\(1\.1, 0, 0, 1\.1/);
      const flower = await flowerRightByRow(page);

      await page.addStyleTag({
        content:
          '.nav-drawer__link--current .halo-title { --halo-color: #00ff00 !important; }' +
          '.nav-drawer__link--current .halo-title__fill { opacity: 0 !important; }',
      });
      const halo = await haloLeftByRow(page);
      expect(
        Object.keys(halo).length,
        'o halo pintado de verde aparece no recorte'
      ).toBeGreaterThan(0);

      const covered = Object.entries(halo)
        .map(([row, haloLeft]) => ({
          row: Number(row),
          over: (flower[Number(row)] ?? 0) - haloLeft,
        }))
        .filter(({ over }) => over > 0);
      expect(covered, 'linhas em que o halo começa antes do fim da flor').toEqual([]);
    });
  }
}

/**
 * O afastamento empurra a fila para a direita no About (#711). Na 1ª largura com o menu em linha
 * (1181 px) e com a fonte de fallback (mais larga, antes da web font), o halo do último item ainda
 * termina antes da fileira do canto (o voltar e a casinha, #707). Medido: 86 px de folga em PT.
 */
for (const path of ['/about', '/en/about']) {
  test(`${path}, 1181 px com a fonte de fallback: a fila do menu não chega ao canto (#711)`, async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'menu em linha, no desktop');
    await page.setViewportSize({ width: 1181, height: 720 });
    await page.route('**/fonts/*.woff2', (route) => route.abort());
    await page.goto(path);
    await page.locator('#nav-trigger').click();
    const drawer = page.locator('#nav-drawer');
    await expect.poll(() => drawer.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
    const { haloRight, cornerLeft } = await page.evaluate(() => {
      let right = Number.NEGATIVE_INFINITY;
      for (const link of document.querySelectorAll('.nav-drawer__link')) {
        const transform = getComputedStyle(link).transform;
        const scale = transform === 'none' ? 1 : new DOMMatrixReadOnly(transform).a;
        for (const title of link.querySelectorAll(':scope > .halo-title')) {
          const layer = title.querySelector('.halo-title__halo')?.getBoundingClientRect();
          const radius = Number(
            title.querySelector('[data-halo-morph]')?.getAttribute('radius') ?? 0
          );
          right = Math.max(right, (layer?.right ?? 0) + radius * scale);
        }
      }
      const corner = document.querySelector('.global-return')?.getBoundingClientRect();
      return { haloRight: right, cornerLeft: corner?.left ?? 0 };
    });
    expect(haloRight).toBeLessThan(cornerLeft);
  });
}
