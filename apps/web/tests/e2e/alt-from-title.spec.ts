import { expect, test } from './fixtures/test';

/**
 * O alt de toda imagem de conteúdo é o título (#384), no idioma da página. O fixture do banco
 * guarda alts antigos diferentes do título (Acervo e Langart): eles não podem chegar ao HTML.
 */

for (const path of ['/archive', '/en/archive']) {
  test(`Acervo (${path}): o alt de cada peça é o título dela`, async ({ page }) => {
    await page.goto(path);
    const items = page.locator('[data-archive-set] [data-archive-item]');
    await expect(items.first()).toBeVisible();

    const pairs = await items.evaluateAll((nodes) =>
      nodes.map((node) => ({
        label: node.getAttribute('aria-label') ?? '',
        alt: node.querySelector('img')?.getAttribute('alt') ?? null,
        lightboxAlt: node.getAttribute('data-archive-alt'),
      }))
    );
    expect(pairs.length).toBeGreaterThan(0);
    for (const { label, alt, lightboxAlt } of pairs) {
      // O aria-label é `Abrir <título>`.
      const title = label.replace(/^Abrir /, '');
      expect(title).not.toBe('');
      expect(alt).toBe(title);
      expect(lightboxAlt).toBe(title);
    }
    expect(pairs.map((pair) => pair.alt)).not.toContain('Alt antigo gravado');
    expect(pairs.map((pair) => pair.alt)).not.toContain('Old stored alt');
  });
}

test('Showcase: o alt da mídia é o título do projeto', async ({ page }) => {
  await page.goto('/showcase/langart');
  const image = page.locator('.showcase-media img').first();
  await expect(image).toHaveAttribute('alt', 'Langart');
});

test('Colagens: o alt da peça é o título, lido do alt antigo do manifesto', async ({ page }) => {
  await page.goto('/colagens');
  // O fixture ainda grava o título das peças em `alt` (formato anterior à #384).
  await expect(page.locator('.colagens__piece img[alt="Colagem 02"]')).toHaveCount(1);
});
