import { mockMusic } from './fixtures/corner';
import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * O canto não anda quando o player de música aparece (#581). Desde a #539 o alto-falante divide a
 * fileira com o "voltar", a casinha e o globo; escondido até a playlist chegar, ele não ocupava
 * lugar, e o globo e o "voltar" andavam ~44 px para a esquerda quando ele entrava (CLS e alvo que
 * foge do dedo). Agora o lugar fica reservado enquanto o estado da playlist é desconhecido.
 *
 * A resposta da playlist fica presa até o teste medir a fileira; depois de soltá-la, o player sai
 * do estado desconhecido para `paused` (preferência gravada, sem depender do autoplay). Prova pelos
 * dois lados: a posição dos controles antes e depois, e nenhum `layout-shift` com origem no canto.
 */

const back = (page: Page) => page.locator('#return-button');
const home = (page: Page) => page.locator('#home-button');
const globe = (page: Page) => page.locator('[data-locale-switch] a[data-locale-option]');
const player = (page: Page) => page.locator('[data-music-player]');

const box = async (locator: Locator) => {
  const b = await locator.boundingBox();
  if (!b) {
    throw new Error('controle sem caixa');
  }
  return { x: b.x, y: b.y };
};

const corner = async (page: Page) => ({
  back: await box(back(page)),
  home: await box(home(page)),
  globe: await box(globe(page)),
});

/**
 * Prende a resposta da playlist até `release()`. `asked` resolve quando o player pede a playlist:
 * registrado antes do `goto`, não perde um pedido que saia cedo.
 */
async function holdPlaylist(page: Page) {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let markAsked = () => {};
  const asked = new Promise<void>((resolve) => {
    markAsked = resolve;
  });
  // A rota registrada por último responde primeiro: espera o portão e passa à do `mockMusic`.
  await page.route('**/catalogs/music.manifest.json', async (route) => {
    markAsked();
    await gate;
    await route.fallback();
  });
  return { release, asked };
}

/** Soma dos `layout-shift` com algum nó de origem dentro da fileira do canto, desde a chamada. */
async function observeCornerShifts(page: Page) {
  await page.evaluate(() => {
    const w = window as Window & { __cornerShift?: number };
    w.__cornerShift = 0;
    const row = document.querySelector('.global-return');
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        value: number;
        sources?: { node?: Node | null }[];
      })[]) {
        if (entry.sources?.some((s) => s.node && row?.contains(s.node))) {
          w.__cornerShift = (w.__cornerShift ?? 0) + entry.value;
        }
      }
    }).observe({ type: 'layout-shift' });
  });
  return () =>
    page.evaluate(() => (window as Window & { __cornerShift?: number }).__cornerShift ?? 0);
}

for (const width of [null, 320] as const) {
  test(`o globo, a casinha e o "voltar" não andam quando a música aparece (${width ?? 'tela do projeto'})`, async ({
    page,
  }) => {
    if (width) {
      await page.setViewportSize({ width, height: 640 });
    }
    await mockMusic(page, 'paused');
    const { release, asked } = await holdPlaylist(page);

    try {
      await page.goto('/about');
      await page.evaluate(() => document.fonts.ready);
      // Um gesto adianta o `scheduleEffect` (#550): o player monta e pede a playlist, que fica presa.
      await page.mouse.click(2, 600);
      await asked;
      await expect(player(page)).toHaveAttribute('data-state', 'pending');
      await expect(globe(page)).toBeVisible();

      const shifts = await observeCornerShifts(page);
      const before = await corner(page);

      release();
      await expect(player(page)).toHaveAttribute('data-state', 'paused');
      await expect(player(page)).toBeVisible();
      // Dois quadros: o layout novo pintou e o observador já recebeu as entradas dele.
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      );

      expect(await shifts()).toBe(0);
      expect(await corner(page)).toEqual(before);
    } finally {
      // Solta a rota-portão mesmo se o teste falhar: nenhum handler fica preso no fim.
      release();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}
