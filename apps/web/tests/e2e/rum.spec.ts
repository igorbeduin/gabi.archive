import { IDLE_QUIET_MS, IDLE_WINDOW_MS } from '../../src/lib/rum-client';
import { expect, type Page, test } from './fixtures/test';

// RUM do site (#161, ADR 015). O servidor de 4327 é o mesmo `dist` com `RUM_ENABLED=true` e
// `RUM_SAMPLE=1` (playwright.config.ts); o de 4325, o padrão, fica sem `RUM_ENABLED`.
const RUM_ON = 'http://localhost:4327';

/** Como o navegador ao trocar de aba: `visibilityState` oculto e o `visibilitychange`. */
async function hidePage(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });
}

type Event = Record<string, unknown> & { t: string; page: string };

async function beaconAfterHide(
  page: Page
): Promise<{ v: number; events: Event[]; status: number }> {
  const request = page.waitForRequest((r) => r.url().endsWith('/api/rum') && r.method() === 'POST');
  const response = page.waitForResponse((r) => r.url().endsWith('/api/rum'));
  await hidePage(page);
  const body = JSON.parse((await request).postData() ?? 'null');
  return { ...body, status: (await response).status() };
}

test.describe('RUM ligado', () => {
  test('a página manda um beacon com os Web Vitals e só os campos do esquema', async ({ page }) => {
    await page.goto(`${RUM_ON}/about`);
    await expect(page.locator('html')).toHaveAttribute('data-rum-sample', '1');
    // O TTFB sai logo; espera o `web-vitals` (import dinâmico) carregar e reportar.
    await page.waitForLoadState('load');
    await page.waitForTimeout(500);
    const beacon = await beaconAfterHide(page);
    expect(beacon.status).toBe(204);
    expect(beacon.v).toBe(1);
    const vitals = beacon.events.filter((e) => e.t === 'vital');
    expect(vitals.map((e) => e.name)).toEqual(expect.arrayContaining(['TTFB', 'CLS']));
    for (const vital of vitals) {
      expect(Object.keys(vital).sort()).toEqual(['name', 'nav', 'page', 'rating', 't', 'value']);
      expect(vital.page).toBe('about');
      expect(typeof vital.value).toBe('number');
    }
    // Nada que identifique a visita ou o caminho exato.
    const text = JSON.stringify(beacon);
    expect(text).not.toMatch(/"id"|navigationURL|entries|localhost/);
  });

  test('a home parada manda o evento idle', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto(`${RUM_ON}/`);
    await page.waitForLoadState('load');
    // Sem mexer o mouse: espera a home ficar parada e a janela fechar.
    await page.waitForTimeout(IDLE_QUIET_MS + IDLE_WINDOW_MS + 1500);
    const beacon = await beaconAfterHide(page);
    const idle = beacon.events.find((e) => e.t === 'idle');
    expect(idle).toMatchObject({ page: 'home', windowMs: IDLE_WINDOW_MS });
    expect(Object.keys(idle ?? {}).sort()).toEqual([
      'animations',
      'frames',
      'framesMs',
      'longtasks',
      'page',
      't',
      'windowMs',
    ]);
  });

  test('a rota recusa outra origem, corpo fora do esquema e corpo grande', async ({ request }) => {
    const valid = {
      v: 1,
      events: [{ t: 'longtask', page: 'home', count: 1, totalMs: 60, maxMs: 60 }],
    };
    const post = (data: unknown, origin = RUM_ON) =>
      request.post(`${RUM_ON}/api/rum`, {
        headers: { origin, 'content-type': 'application/json' },
        data: typeof data === 'string' ? data : JSON.stringify(data),
      });
    expect((await post(valid)).status()).toBe(204);
    expect((await post(valid, 'https://outro.site')).status()).toBe(403);
    expect((await post({ v: 1, events: [], extra: 1 })).status()).toBe(400);
    expect((await post('não é json')).status()).toBe(400);
    expect((await post('x'.repeat(9000))).status()).toBe(413);
  });
});

test.describe('RUM desligado (sem RUM_ENABLED)', () => {
  test('nada no HTML, nenhum beacon e a rota não existe', async ({ page, request, baseURL }) => {
    let beacons = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/rum')) {
        beacons += 1;
      }
    });
    await page.goto('/about');
    await page.waitForLoadState('load');
    await expect(page.locator('html')).not.toHaveAttribute('data-rum-sample', /.*/);
    await hidePage(page);
    await page.waitForTimeout(1000);
    expect(beacons).toBe(0);
    const response = await request.post('/api/rum', {
      headers: { origin: baseURL ?? '' },
      data: JSON.stringify({ v: 1, events: [] }),
    });
    expect(response.status()).toBe(404);
  });
});
