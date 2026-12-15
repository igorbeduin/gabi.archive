import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hoverUntilMediaLoaded } from './fixtures/directory';
import {
  armAttributePulse,
  gotoAndSettle,
  settleRouterNavigation,
  settleScrollTweens,
} from './fixtures/settle';
import { expect, test } from './fixtures/test';

// Os helpers de espera dos E2E (#329), numa página mínima, sem servidor nem banco; o da navegação do
// `ClientRouter` (#785) usa o site.
const PNG = readFileSync(join(import.meta.dirname, 'fixtures/r2-image.png'));
const HOVER_A = 'https://media.example.r2.dev/hover/card-a.jpg';
const HOVER_B = 'https://media.example.r2.dev/hover/card-b.jpg';

test.describe('helpers de espera dos E2E', () => {
  // Os helpers não dependem do navegador: um projeto basta.
  test.beforeEach(({ browserName }) => {
    test.skip(browserName !== 'chromium', 'helpers de espera — só Chromium');
  });

  test('armAttributePulse pega um pulso true → false curto demais para o expect', async ({
    page,
  }) => {
    await page.setContent('<div id="target" data-flag="false"></div>');
    const pulse = await armAttributePulse(page, '#target', 'data-flag');

    // O `true` não sobrevive à tarefa: nenhuma leitura de fora o vê, só o MutationObserver.
    await page.evaluate(() => {
      const element = document.getElementById('target') as HTMLElement;
      element.dataset.flag = 'true';
      element.dataset.flag = 'false';
    });

    await pulse();
    await expect(page.locator('#target')).toHaveAttribute('data-flag', 'false');
  });

  test('armAttributePulse pega o pulso em tarefas separadas e ignora o false sem true antes', async ({
    page,
  }) => {
    await page.setContent('<div id="target" data-flag="false"></div>');
    const pulse = await armAttributePulse(page, '#target', 'data-flag');

    await page.evaluate(() => {
      const element = document.getElementById('target') as HTMLElement;
      element.dataset.flag = 'false';
    });
    await expect(pulse({ timeout: 500 })).rejects.toThrow(/Timeout/);

    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const element = document.getElementById('target') as HTMLElement;
          element.dataset.flag = 'true';
          setTimeout(() => {
            element.dataset.flag = 'false';
            resolve();
          }, 50);
        })
    );
    await pulse();
  });

  test('settleScrollTweens falha sem nenhum elemento animado, em vez de passar vazio', async ({
    page,
  }) => {
    await page.setContent('<main>sem tilt, rotação nem chaveiro</main>');
    await expect(settleScrollTweens(page)).rejects.toThrow(/nenhum elemento casa/);
  });

  test('hoverUntilMediaLoaded só volta quando o fundo mostra a mídia do card já baixada (#650)', async ({
    page,
  }) => {
    // A mídia do card B fica presa até o teste soltar: é o r2.dev lento, sem relógio. A do card A
    // responde na hora.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let requestedB = false;
    await page.route('https://media.example.r2.dev/**', async (route) => {
      if (new URL(route.request().url()).pathname === new URL(HOVER_B).pathname) {
        requestedB = true;
        await held;
      }
      await route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    });
    // Cada card baixa a própria mídia e só então a põe no fundo, que até lá mostra a anterior já
    // carregada: só a comparação de caminho segura o helper. O B pede a URL com uma query (`?cors=1`,
    // a variante que o `GlobalBackgroundMedia` usava até a #771): o caminho é o mesmo.
    await page.setContent(`
      <img id="global-bg-video" alt="">
      <a class="video-hover-trigger" href="#" data-video-src="${HOVER_A}" data-fetch="${HOVER_A}"
         style="display:block;width:200px;height:60px">A</a>
      <a class="video-hover-trigger" href="#" data-video-src="${HOVER_B}" data-fetch="${HOVER_B}?cors=1"
         style="display:block;width:200px;height:60px">B</a>
      <script>
        for (const card of document.querySelectorAll('.video-hover-trigger')) {
          card.addEventListener('mouseenter', () => {
            const next = new Image();
            next.onload = () => {
              document.getElementById('global-bg-video').src = next.src;
            };
            next.src = card.dataset.fetch;
          });
        }
      </script>`);
    const cards = page.locator('.video-hover-trigger');
    const bgPath = () =>
      page
        .locator('#global-bg-video')
        .evaluate((img: HTMLImageElement) =>
          img.complete && img.naturalWidth > 0 ? new URL(img.src).pathname : null
        );

    await hoverUntilMediaLoaded(page, cards.nth(0));
    expect(await bgPath()).toBe(new URL(HOVER_A).pathname);

    let done = false;
    const waiting = hoverUntilMediaLoaded(page, cards.nth(1)).then(() => {
      done = true;
    });
    await expect.poll(() => requestedB).toBe(true);
    // Dois quadros depois do pedido, o hover já terminou e o fundo ainda mostra A, carregada; só a
    // mídia presa segura o helper.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    );
    expect(await bgPath()).toBe(new URL(HOVER_A).pathname);
    expect(done).toBe(false);

    release();
    await waiting;
    expect(await bgPath()).toBe(new URL(HOVER_B).pathname);
  });

  test('settleRouterNavigation espera a troca da rota, não só a ausência da transição (#785)', async ({
    page,
  }) => {
    await gotoAndSettle(page, '/about');
    await settleRouterNavigation(page, () => page.locator('#home-button').click());
    await expect(page.locator('body')).toHaveAttribute('data-path', '/');

    // A busca da /about na volta pelo histórico fica presa até o teste soltar: é o servidor lento da
    // máquina carregada, sem relógio.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let requested = false;
    await page.route(
      (url) => url.pathname === '/about',
      async (route) => {
        requested = true;
        await held;
        await route.continue();
      }
    );

    // O caminho do `body` no instante em que o helper volta.
    const settledPath = settleRouterNavigation(page, () => page.goBack()).then(() =>
      page.locator('body').getAttribute('data-path')
    );
    await expect.poll(() => requested).toBe(true);
    // A URL já é a da /about e o `<html>` ainda não tem `data-astro-transition`: o Astro só o põe
    // depois da busca. Uma espera só pela ausência dele voltaria aqui, com o `body` da Home.
    expect(new URL(page.url()).pathname).toBe('/about');
    await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition');
    expect(await page.locator('body').getAttribute('data-path')).toBe('/');

    // Dá ao helper a chance de voltar antes da hora; o certo é ele continuar esperando. O prazo só
    // limita a detecção do defeito: com o helper certo, a soltura vem sempre depois dele.
    await Promise.race([settledPath, new Promise((resolve) => setTimeout(resolve, 2_000))]);
    release();
    expect(await settledPath).toBe('/about');
    expect(await page.locator('html').getAttribute('data-astro-transition')).toBeNull();
  });
});
