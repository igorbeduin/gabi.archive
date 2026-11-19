import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from './fixtures/test';

/** #515: o selo "BETA" só aparece no host do beta; no build do E2E (host local), nunca. */
for (const path of ['/', '/about', '/archive', '/colagens']) {
  test(`${path}: sem selo BETA no host local`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('[data-beta-badge]')).toHaveCount(0);
  });
}

/**
 * O host do E2E é local, então o selo é posto à mão na fileira do canto (como o `BetaBadge` o
 * renderiza no beta) para medir onde ele cai com o CSS de verdade.
 *
 * Cópia do markup de `apps/web/src/components/ui/BetaBadge/BetaBadge.astro` (`span.beta-badge`
 * com `data-beta-badge`), conferido por `apps/web/tests/unit/beta-badge.test.ts`. Mudou a classe,
 * o atributo ou o lugar dele na fileira (o `Layout.astro` o põe no início da `.global-return`)? Mude
 * aqui também, senão este E2E mede um selo que o site não renderiza mais.
 */
async function injectBadge(page: Page) {
  await page.evaluate(() => {
    const badge = document.createElement('span');
    badge.className = 'beta-badge';
    badge.dataset.betaBadge = '';
    badge.textContent = 'beta';
    document.querySelector('.global-return')?.prepend(badge);
  });
  return page.evaluate(() => {
    const box = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect().toJSON() as DOMRect;
    return {
      badge: box('[data-beta-badge]'),
      trigger: box('.nav-trigger'),
      back: box('.return-button'),
    };
  });
}

const overlaps = (a: DOMRect, b: DOMRect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

const SILENCE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/silence.mp3'));

/** Playlist mockada e pausada (como o `mockMusic(page, 'paused')` do `corner-icons.spec.ts`): a fileira mais larga. */
async function showMusicPaused(page: Page) {
  await page.addInitScript(() => {
    try {
      localStorage.setItem('gabi-music', 'paused');
    } catch {
      // sem storage o player não fica pausado e a espera do estado abaixo falha
    }
  });
  await page.route('**/catalogs/music.manifest.json', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        version: 1,
        catalog: 'music',
        mode: 'loop',
        order: ['lullaby'],
        items: {
          lullaby: { id: 'lullaby', key: 'music/lullaby.mp3', title: 'Lullaby', ext: 'mp3' },
        },
      }),
    })
  );
  await page.route('**/music/*.mp3*', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/mpeg', body: SILENCE })
  );
}

/** `$beta-badge-min` e `$corner-row-beta-full-min` (`packages/styles/_variables.scss`). */
const BETA_BADGE_MIN = 349;
const CORNER_ROW_BETA_FULL_MIN = 399;

for (const viewport of [
  { width: 320, height: 640 },
  { width: 360, height: 640 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
  { width: 400, height: 844 },
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
]) {
  test(`selo no beta, ${viewport.width}×${viewport.height}: fora da área da flor e na fileira`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await showMusicPaused(page);
    await page.goto('/archive');
    await expect(page.locator('[data-music-player]')).toHaveAttribute('data-state', 'paused');
    await page.evaluate(() => document.fonts.ready);
    const { badge, trigger, back } = await injectBadge(page);
    const word = await page.locator('.return-button__word').boundingBox();
    if (viewport.width <= BETA_BADGE_MIN) {
      // Nem com o "voltar" só na seta o selo cabe: ele some.
      await expect(page.locator('[data-beta-badge]')).toBeHidden();
      return;
    }
    expect(overlaps(badge, trigger)).toBe(false);
    // Nada da fileira começa na área reservada da flor (#364): o botão mais a folga de 16 px.
    expect(badge.left, `selo em ${badge.left}`).toBeGreaterThanOrEqual(trigger.right + 16);
    // Não passa da altura do "voltar" (a fileira não desce) e fica antes dele, na mesma linha.
    expect(badge.top).toBeGreaterThanOrEqual(back.top - 0.5);
    expect(badge.bottom).toBeLessThanOrEqual(back.bottom + 0.5);
    expect(badge.right).toBeLessThanOrEqual(back.left);
    // Até o corte do beta, o "voltar" fica só com a seta.
    if (viewport.width <= CORNER_ROW_BETA_FULL_MIN) {
      expect(word?.width ?? 0).toBeLessThanOrEqual(1);
    } else {
      expect(word?.width ?? 0).toBeGreaterThan(20);
    }
  });
}

test('com o menu aberto o selo sai de cena', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/archive');
  await injectBadge(page);
  const badge = page.locator('[data-beta-badge]');
  await expect(badge).toBeVisible();
  // Pelo clique na flor (#530): prova também a ligação do `NavMenu` com o `data-nav-open` do body.
  const trigger = page.locator('.nav-trigger');
  await trigger.click();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('body')).toHaveAttribute('data-nav-open', 'true');
  await expect(badge).toBeHidden();
});
