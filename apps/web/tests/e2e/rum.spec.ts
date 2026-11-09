import { IDLE_QUIET_MS, IDLE_WINDOW_MS } from '../../src/lib/rum-client';
import { expect, type Page, test } from './fixtures/test';

// RUM do site (#161, ADR 015). O servidor de 4327 é o mesmo `dist` com `RUM_ENABLED=true` e
// `RUM_SAMPLE=1` (playwright.config.ts); o de 4325, o padrão, fica sem `RUM_ENABLED`.
const RUM_ON = 'http://localhost:4327';

/**
 * Como o navegador ao trocar de aba e voltar: `visibilityState` oculto e o `visibilitychange`, e
 * depois visível de novo, para a próxima tentativa encontrar a página como estava.
 */
async function hidePage(page: Page) {
  await page.evaluate(() => {
    const dispatch = (state: string) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    };
    dispatch('hidden');
    dispatch('visible');
  });
}

type Event = Record<string, unknown> & { t: string; page: string };
type Beacon = { v: number; events: Event[]; status: number };

/** Guarda cada beacon (corpo e status) que a página manda. */
function collectBeacons(page: Page) {
  const beacons: Beacon[] = [];
  page.on('response', async (response) => {
    const request = response.request();
    if (request.url().endsWith('/api/rum') && request.method() === 'POST') {
      const body = JSON.parse(request.postData() ?? 'null');
      beacons.push({ ...body, status: response.status() });
    }
  });
  return beacons;
}

/**
 * Oculta a página até chegar um beacon com o que `ready` espera: o `web-vitals` vem por
 * `import()` dinâmico, e o tempo dele carregar varia (sem espera fixa).
 */
async function hideUntil(
  page: Page,
  beacons: Beacon[],
  ready: (events: Event[]) => boolean
): Promise<Event[]> {
  const all = () => beacons.flatMap((b) => b.events);
  await expect
    .poll(
      async () => {
        await hidePage(page);
        return ready(all());
      },
      // Entre uma ocultação e a próxima, o intervalo do poll dá tempo de o beacon chegar.
      { timeout: 15_000, intervals: [200] }
    )
    .toBe(true);
  return all();
}

test.describe('RUM ligado', () => {
  test('a página manda um beacon com os Web Vitals e só os campos do esquema', async ({
    page,
    browserName,
  }) => {
    const beacons = collectBeacons(page);
    await page.goto(`${RUM_ON}/about`);
    await expect(page.locator('html')).toHaveAttribute('data-rum-sample', '1');
    // O `web-vitals` vem em dois `import()` (o cliente do RUM e o pacote): oculta só depois.
    await page.waitForLoadState('networkidle');
    // O CLS só existe no Chromium (`layout-shift`); o TTFB, em todos.
    const expected = browserName === 'chromium' ? ['TTFB', 'CLS'] : ['TTFB'];
    const events = await hideUntil(page, beacons, (all) =>
      expected.every((name) => all.some((e) => e.t === 'vital' && e.name === name))
    );
    expect(beacons.every((b) => b.status === 204 && b.v === 1)).toBe(true);
    for (const vital of events.filter((e) => e.t === 'vital')) {
      expect(Object.keys(vital).sort()).toEqual(['name', 'nav', 'page', 'rating', 't', 'value']);
      expect(vital.page).toBe('about');
      expect(typeof vital.value).toBe('number');
    }
    // Nada que identifique a visita ou o caminho exato.
    expect(JSON.stringify(beacons)).not.toMatch(/"id"|navigationURL|entries|localhost/);
  });

  test('a home parada manda o evento idle', async ({ page }) => {
    test.setTimeout(60_000);
    const beacons = collectBeacons(page);
    await page.goto(`${RUM_ON}/`);
    await page.waitForLoadState('networkidle');
    // Sem mexer o mouse: espera a home ficar parada e a janela fechar (com folga: ocultar antes
    // de a janela fechar a descarta).
    await page.waitForTimeout(IDLE_QUIET_MS + IDLE_WINDOW_MS + 3000); // espera-fixa: o objeto do teste é a home ficar parada até a janela de ociosidade fechar
    const events = await hideUntil(page, beacons, (all) => all.some((e) => e.t === 'idle'));
    const idle = events.find((e) => e.t === 'idle');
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
    await page.waitForTimeout(1000); // espera-fixa: provar que nenhum beacon sai exige deixar o tempo passar
    expect(beacons).toBe(0);
    const response = await request.post('/api/rum', {
      headers: { origin: baseURL ?? '' },
      data: JSON.stringify({ v: 1, events: [] }),
    });
    expect(response.status()).toBe(404);
  });
});
