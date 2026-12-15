import type { Page } from '@playwright/test';
import { expect } from './test';

/**
 * Página pronta para medir ou capturar: rede ociosa e fontes carregadas (#304). Nenhuma página tem
 * tween de entrada do GSAP (só rodam com scroll, hover ou menu); o pulso CSS do placeholder do
 * `ResponsiveImage` some quando a imagem carrega, e o `networkidle` cobre as imagens.
 */
export async function settlePage(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Home pronta: além de `settlePage`, o init da Home rodou. O `tryInitHome` é síncrono (seções,
 * textos, colagem e modo debug na mesma tarefa), e o `data-home-section-bound` só existe depois
 * dele: o SSR não o renderiza.
 */
export async function settleHome(page: Page) {
  await settlePage(page);
  await expect(page.locator('[data-home-section-bound="true"]').first()).toBeAttached();
}

/** Os elementos que o scroll da Home anima (tilt, rotação e chaveiro). */
const SCROLL_TWEEN_SELECTOR = '[data-scroll-tilt], [data-scroll-rotate], [data-home-chaveiro]';

/**
 * Espera os tweens do scroll da Home (tilt, rotação e chaveiro) assentarem: o GSAP muda o
 * `transform` a cada quadro enquanto anima, então dois quadros seguidos iguais = parado. Sem
 * nenhum elemento casando com os seletores (atributo renomeado), falha: um snapshot vazio passaria
 * no segundo quadro sem esperar nada (#329).
 */
export async function settleScrollTweens(page: Page) {
  await expect(
    page.locator(SCROLL_TWEEN_SELECTOR),
    `settleScrollTweens: nenhum elemento casa com ${SCROLL_TWEEN_SELECTOR}`
  ).not.toHaveCount(0);
  await page.waitForFunction(
    (selector) => {
      const state = window as Window & { __scrollTweenSnapshot?: string };
      const elements = Array.from(document.querySelectorAll(selector));
      if (elements.length === 0) {
        return false;
      }
      const snapshot = elements.map((el) => getComputedStyle(el).transform).join('|');
      const still = snapshot === state.__scrollTweenSnapshot;
      state.__scrollTweenSnapshot = snapshot;
      return still;
    },
    SCROLL_TWEEN_SELECTOR,
    { polling: 'raf' }
  );
}

/**
 * Arma, antes da ação que o dispara, a espera de um pulso de um atributo: `name` vai a `'true'` e
 * depois volta a `'false'` em `selector`. Um `MutationObserver` na página registra cada troca, então
 * o pulso conta mesmo quando o `'true'` dura menos que o intervalo de leitura de um `expect` (runner
 * carregado, #329). Devolve a função que espera o pulso terminar.
 */
export async function armAttributePulse(page: Page, selector: string, name: string) {
  const key = `__attributePulse:${selector}:${name}`;
  await page.evaluate(
    ({ selector, name, key }) => {
      const element = document.querySelector(selector);
      if (!element) {
        throw new Error(`armAttributePulse: nenhum elemento casa com ${selector}`);
      }
      const state = window as unknown as Record<string, boolean>;
      state[key] = false;
      let sawTrue = false;
      const observer = new MutationObserver((records) => {
        // O valor depois de cada troca é o `oldValue` da troca seguinte; o da última, o atual.
        // Assim, um `true` → `false` no mesmo lote de registros não se perde.
        records.forEach((_, index) => {
          const value =
            index + 1 < records.length ? records[index + 1].oldValue : element.getAttribute(name);
          if (value === 'true') {
            sawTrue = true;
          } else if (value === 'false' && sawTrue) {
            observer.disconnect();
            state[key] = true;
          }
        });
      });
      observer.observe(element, {
        attributes: true,
        attributeFilter: [name],
        attributeOldValue: true,
      });
    },
    { selector, name, key }
  );
  return (options?: { timeout?: number }) =>
    page.waitForFunction(
      (key) => (window as unknown as Record<string, boolean>)[key] === true,
      key,
      options
    );
}

/** Prazo das esperas de navegação: com a máquina carregada, a volta pelo histórico passou dos 5 s (#707). */
const NAVIGATION_TIMEOUT = 15_000;

/**
 * Arma, antes do clique que navega pelo `ClientRouter`, a espera do `astro:page-load` da rota nova.
 * A URL e o `body` mudam no swap, mas o `astro:page-load` só sai depois de o Astro rodar os scripts
 * da página nova, e o `syncWithRoute` do menu da flor fecha o menu nele. Um clique na flor entre o
 * swap e o `astro:page-load` abre um menu que o evento fecha logo depois; com a máquina carregada,
 * esse intervalo cresce (#750). Devolve a função que espera o evento.
 */
export async function armPageLoad(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __armedPageLoad?: boolean };
    w.__armedPageLoad = false;
    document.addEventListener(
      'astro:page-load',
      () => {
        w.__armedPageLoad = true;
      },
      { once: true }
    );
  });
  // 15 s, como o `settleRouterNavigation`: se a navegação virar um reload completo, o evento
  // armado não chega e o erro sai aqui, não no timeout genérico do teste.
  return () =>
    page.waitForFunction(
      () => (window as unknown as { __armedPageLoad?: boolean }).__armedPageLoad === true,
      undefined,
      { timeout: NAVIGATION_TIMEOUT }
    );
}

/**
 * Faz uma navegação do `ClientRouter` (clique, `goBack`, `goForward`) e espera ela acabar (#785):
 * primeiro o `astro:page-load` da rota nova, armado antes da ação, depois o fim da view transition
 * (o Astro tira `data-astro-transition` do `<html>` quando ela acaba; no WebKit a página fica por
 * baixo da camada da transição até lá, #707).
 *
 * Esperar só a ausência de `data-astro-transition` não basta: o Astro só põe o atributo **depois**
 * de buscar a página nova (`transition()` do router). Logo depois do `goBack`, a URL já mudou no
 * `popstate`, mas a busca ainda corre e o atributo ainda não existe; com a máquina carregada a busca
 * passa dos 5 s do `expect` seguinte, que via o `body` da rota anterior. O evento é o sinal de que a
 * troca aconteceu e os scripts da rota nova rodaram.
 */
export async function settleRouterNavigation(page: Page, navigate: () => Promise<unknown>) {
  const pageLoad = await armPageLoad(page);
  await navigate();
  await pageLoad();
  await expect(page.locator('html')).not.toHaveAttribute('data-astro-transition', /.*/, {
    timeout: NAVIGATION_TIMEOUT,
  });
}

/**
 * Abre `path` com `page.goto` e espera o `astro:page-load` da primeira carga (#785): o script
 * persistido do menu (`NavMenu`) e os das páginas rodam nele. O ouvinte entra por `addInitScript`,
 * antes de qualquer script da página, para não perder o evento.
 */
export async function gotoAndSettle(page: Page, path: string) {
  await page.addInitScript(() => {
    document.addEventListener(
      'astro:page-load',
      () => {
        (window as unknown as { __initialPageLoad?: boolean }).__initialPageLoad = true;
      },
      { once: true }
    );
  });
  await page.goto(path);
  await page.waitForFunction(
    () => (window as unknown as { __initialPageLoad?: boolean }).__initialPageLoad === true,
    undefined,
    { timeout: NAVIGATION_TIMEOUT }
  );
}

/** Espera a troca de estado da Home acabar (#705): o `data-home-switching` sai no fim dela. */
export async function settleHomeState(page: Page) {
  await page.waitForFunction(
    () => !document.querySelector('[data-home-sections]')?.hasAttribute('data-home-switching')
  );
}

/**
 * Leva a Home da abertura ao estado "menu" (#705) com um gesto de teclado (PageDown) e espera a
 * transição acabar: o layout de sempre, com a dica e o menu, que as specs da Home medem. Com o debug
 * ligado a Home já está no menu, e o gesto não muda nada.
 */
export async function openHomeMenu(page: Page) {
  const shell = page.locator('[data-home-sections]');
  await expect(page.locator('[data-home-section-bound="true"]').first()).toBeAttached();
  await page.keyboard.press('PageDown');
  await expect(shell).toHaveAttribute('data-home-state', 'menu');
  await settleHomeState(page);
}
