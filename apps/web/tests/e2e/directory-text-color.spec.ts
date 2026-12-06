import { expect, type Locator, type Page, test } from './fixtures/test';

/**
 * #720 (decisão do dono, 06/12/2026) — cor da fonte do case em foco nas listas de Branding e
 * Trabalhos. Em repouso nada muda. No hover de um case com cor (`textColor` do catálogo), a lista
 * inteira (títulos, números, anos e linhas) passa a essa cor, sem halo e sem irmão esmaecido, e
 * troca junto com o case em foco. No hover de um case sem cor, a lista volta ao de antes: letra
 * preta e halo branco. No fixture, só o terceiro case de cada lista tem cor.
 */

const DARK = 'rgb(26, 26, 26)';
const LISTS = [
  { path: '/branding', colored: 2, color: 'rgb(255, 209, 102)' }, // #ffd166, Catarine Camargo
  { path: '/trabalhos', colored: 2, color: 'rgb(154, 209, 212)' }, // #9ad1d4, Djs Gostosas
] as const;

type CardInk = {
  title: string;
  number: string;
  year: string | null;
  /** Fundo da linha fina abaixo do case (o `::before` do link); o último não tem linha. */
  rule: string | null;
  opacity: number;
  haloOpacity: number;
  numberOutline: string;
};

/** A cor de cada parte de cada case, como o navegador a pinta agora. */
function readInks(page: Page): Promise<CardInk[]> {
  return page.locator('.directory .video-hover-trigger').evaluateAll((cards) =>
    cards.map((card, index) => {
      const style = (selector: string) => {
        const el = card.querySelector(selector);
        return el ? getComputedStyle(el) : null;
      };
      const opacities = [...card.children].map((child) => Number(getComputedStyle(child).opacity));
      return {
        title: style('.project-card__title .halo-title__fill')?.color ?? '',
        number: style('.project-card__number')?.color ?? '',
        year: style('.project-card__year')?.color ?? null,
        rule: index < cards.length - 1 ? getComputedStyle(card, '::before').backgroundColor : null,
        opacity: Math.min(Number(getComputedStyle(card).opacity), ...opacities),
        haloOpacity: Number(style('.project-card__title .halo-title__halo')?.opacity ?? -1),
        numberOutline: style('.project-card__number')?.getPropertyValue('--outline-color') ?? '',
      };
    })
  );
}

/**
 * Espera o fim das transições da lista (a opacidade do halo) e lê as cores. Só as da lista: uma
 * animação infinita fora dela (a do `MusicPlayer`) nunca termina e travaria o `finished`.
 */
async function settledInks(page: Page): Promise<CardInk[]> {
  await page.evaluate(() =>
    Promise.all(
      (document.querySelector('.directory')?.getAnimations({ subtree: true }) ?? []).map(
        (animation) => animation.finished.catch(() => null)
      )
    )
  );
  return readInks(page);
}

function expectAllInk(inks: CardInk[], color: string, halo: 0 | 1) {
  for (const [index, ink] of inks.entries()) {
    const where = `case ${index + 1}`;
    expect(ink.title, `${where}: título`).toBe(color);
    expect(ink.number, `${where}: número`).toBe(color);
    if (ink.year !== null) {
      expect(ink.year, `${where}: ano`).toBe(color);
    }
    if (ink.rule !== null) {
      expect(ink.rule, `${where}: linha`).toBe(color);
    }
    expect(ink.opacity, `${where}: opacidade`).toBe(1);
    expect(ink.haloOpacity, `${where}: halo`).toBe(halo);
  }
}

async function hoverCase(page: Page, cards: Locator, index: number) {
  await cards.nth(index).hover();
  await expect(cards.nth(index)).toHaveClass(/\bis-hovered\b/);
  await expect(page.locator('.directory')).toHaveClass(/\bhas-bg\b/);
}

/** Chega ao case pelo Tab, o caminho real do teclado (o foco fica `:focus-visible`). */
async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 40; presses += 1) {
    if (await target.evaluate((el) => el === document.activeElement)) {
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error('o Tab não chegou ao case');
}

test.describe('Cor da fonte do case em foco nas listas (#720)', () => {
  test.skip(({ isMobile }) => isMobile, 'hover de mouse, só no desktop');

  for (const { path, colored, color } of LISTS) {
    test(`${path}: repouso igual, hover com a cor do case em foco e sem cor volta ao halo branco`, async ({
      page,
    }) => {
      await page.goto(path);
      const cards = page.locator('.directory .video-hover-trigger');
      await expect(cards).toHaveCount(3);
      await expect(cards.nth(0)).toHaveAttribute('data-hover-bound', 'true');
      // Só o case com cor leva o `data-`; o valor é o hex do catálogo.
      await expect(cards.nth(colored)).toHaveAttribute('data-text-color', /^#[0-9a-f]{6}$/);
      await expect(cards.nth(0)).not.toHaveAttribute('data-text-color');

      // Repouso: letra escura, linhas escuras, sem halo.
      expectAllInk(await settledInks(page), DARK, 0);

      // Hover no case com cor: a lista inteira na cor dele, sem halo e sem transparência.
      await hoverCase(page, cards, colored);
      await expect(page.locator('.directory')).toHaveClass(/\bdirectory--text-color\b/);
      expectAllInk(await settledInks(page), color, 0);

      // Hover num case sem cor: letra escura e o halo branco de antes, em todos e opacos.
      await hoverCase(page, cards, 0);
      await expect(page.locator('.directory')).not.toHaveClass(/\bdirectory--text-color\b/);
      const plain = await settledInks(page);
      expectAllInk(plain, DARK, 1);
      for (const ink of plain) {
        // O Sass encurta `#ffffff` para `#fff`.
        expect(ink.numberOutline.trim()).toMatch(/^#fff(fff)?$/i);
      }

      // De volta ao case com cor: a cor troca junto com o case em foco.
      await hoverCase(page, cards, colored);
      expectAllInk(await settledInks(page), color, 0);

      // Fora da lista, quando o fundo some, volta o repouso.
      await page.mouse.move(2, 2);
      await expect(page.locator('.directory')).not.toHaveClass(/\bhas-bg\b/);
      expectAllInk(await settledInks(page), DARK, 0);
    });
  }

  test('/trabalhos: com o foco do teclado no case com cor, a lista usa a cor dele', async ({
    page,
  }) => {
    await page.goto('/trabalhos');
    const cards = page.locator('.directory .video-hover-trigger');
    await expect(cards.nth(2)).toHaveAttribute('data-hover-bound', 'true');
    await tabTo(page, cards.nth(2));
    expectAllInk(await settledInks(page), 'rgb(154, 209, 212)', 0);
  });

  test('/trabalhos: foco do mouse (Ctrl+clique) não deixa a lista colorida em repouso', async ({
    page,
  }) => {
    await page.goto('/trabalhos');
    const cards = page.locator('.directory .video-hover-trigger');
    await expect(cards.nth(2)).toHaveAttribute('data-hover-bound', 'true');
    // Sem navegar nem abrir aba: só importa o foco que o `mousedown` põe no link.
    await page.evaluate(() =>
      window.addEventListener('click', (event) => event.preventDefault(), { capture: true })
    );
    await cards.nth(2).click({ modifiers: ['Control'] });
    await expect(cards.nth(2)).toBeFocused();
    await page.mouse.move(2, 2);
    await expect(page.locator('.directory')).not.toHaveClass(/\bhas-bg\b/);
    expectAllInk(await settledInks(page), DARK, 0);
  });

  test('/trabalhos: com o foco do teclado num case com cor, sair do hover de outro devolve a cor dele', async ({
    page,
  }) => {
    await page.goto('/trabalhos');
    const cards = page.locator('.directory .video-hover-trigger');
    await expect(cards.nth(2)).toHaveAttribute('data-hover-bound', 'true');
    await tabTo(page, cards.nth(2));
    // O mouse num case sem cor: letra escura e halo branco, enquanto o mouse está nele.
    await hoverCase(page, cards, 0);
    expectAllInk(await settledInks(page), DARK, 1);
    await page.mouse.move(2, 2);
    await expect(page.locator('.directory')).toHaveClass(/\bdirectory--text-color\b/);
    await expect(page.locator('.directory')).not.toHaveClass(/\bhas-bg\b/);
    expectAllInk(await settledInks(page), 'rgb(154, 209, 212)', 0);
  });

  test('/branding: de um case com cor para outro com cor, a lista nunca passa pela cor escura', async ({
    page,
  }) => {
    await page.goto('/branding');
    const cards = page.locator('.directory .video-hover-trigger');
    await expect(cards.nth(1)).toHaveAttribute('data-hover-bound', 'true');
    // Segundo case com cor (o fixture só tem um por lista): o script lê o `data-` no hover.
    await cards.nth(1).evaluate((el) => el.setAttribute('data-text-color', '#336699'));
    await hoverCase(page, cards, 2);
    expectAllInk(await settledInks(page), 'rgb(255, 209, 102)', 0);

    // Grava a cor do primeiro título a cada quadro enquanto o mouse sobe do 3º case ao 2º.
    await page.evaluate(() => {
      const w = window as unknown as { __inks: string[]; __stop: boolean };
      w.__inks = [];
      w.__stop = false;
      const fill = document.querySelector('.video-hover-trigger .halo-title__fill');
      const sample = () => {
        if (fill) {
          w.__inks.push(getComputedStyle(fill).color);
        }
        if (!w.__stop) {
          requestAnimationFrame(sample);
        }
      };
      sample();
    });
    const from = await cards.nth(2).boundingBox();
    const to = await cards.nth(1).boundingBox();
    if (!from || !to) {
      throw new Error('cases sem caixa');
    }
    const x = from.x + 20;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.move(x, to.y + to.height / 2, { steps: 24 });
    await expect(cards.nth(1)).toHaveClass(/\bis-hovered\b/);
    const inks = await page.evaluate(() => {
      const w = window as unknown as { __inks: string[]; __stop: boolean };
      w.__stop = true;
      return w.__inks;
    });
    expect(inks.length).toBeGreaterThan(0);
    expect(inks.filter((ink) => ink === DARK)).toEqual([]);
    expectAllInk(await settledInks(page), 'rgb(51, 102, 153)', 0);
  });

  test('/branding: um data-text-color fora do hex não vira cor (a regex roda de novo no site)', async ({
    page,
  }) => {
    await page.goto('/branding');
    const cards = page.locator('.directory .video-hover-trigger');
    await expect(cards.nth(2)).toHaveAttribute('data-hover-bound', 'true');
    await cards
      .nth(2)
      .evaluate((el) => el.setAttribute('data-text-color', 'red; background: url(x.png)'));
    await hoverCase(page, cards, 2);
    await expect(page.locator('.directory')).not.toHaveClass(/\bdirectory--text-color\b/);
    expect(
      await page
        .locator('.directory')
        .evaluate((el) => (el as HTMLElement).style.getPropertyValue('--directory-text-color'))
    ).toBe('');
    expectAllInk(await settledInks(page), DARK, 1);
  });
});

// Toque (#720): o `mouseenter` de compatibilidade do tap põe `has-bg` e a cor, mas sem
// `(hover: hover) and (pointer: fine)` a lista não muda antes de navegar.
test.describe('Cor da fonte nas listas, no toque (#720)', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 393, height: 851 } });
  // O Firefox não aceita isMobile: este pulo vem logo depois do isMobile por causa da guarda
  // do #436 (scripts/ci/e2e-firefox-mobile.test.mjs). O toque é medido no Chromium, o do CI.
  test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');
  test.skip(({ browserName }) => browserName !== 'chromium', 'isMobile só no Chromium aqui');

  test('/trabalhos: o tap num case com cor não pinta a lista', async ({ page }) => {
    await page.goto('/trabalhos');
    const cards = page.locator('.directory .video-hover-trigger');
    await expect(cards.nth(2)).toHaveAttribute('data-hover-bound', 'true');
    // O estado é lido no próprio `mouseenter`, num listener que roda depois do do componente.
    await page.evaluate(() => {
      window.addEventListener('click', (event) => event.preventDefault(), { capture: true });
      const cases = [...document.querySelectorAll<HTMLElement>('.directory .video-hover-trigger')];
      const w = window as unknown as { __onTap?: unknown };
      cases[2]?.addEventListener(
        'mouseenter',
        () => {
          const directory = cases[2].closest('.directory');
          w.__onTap = {
            classes: ['has-bg', 'directory--text-color'].filter((name) =>
              directory?.classList.contains(name)
            ),
            inks: cases.map((el) => {
              const fill = el.querySelector('.halo-title__fill');
              return fill ? getComputedStyle(fill).color : '';
            }),
          };
        },
        { once: true }
      );
    });
    await cards.nth(2).tap();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __onTap?: unknown }).__onTap ?? null))
      .toEqual({
        // Testemunha: o componente marcou a lista com o fundo e a cor…
        classes: ['has-bg', 'directory--text-color'],
        // …mas a letra continua a escura de repouso.
        inks: [DARK, DARK, DARK],
      });
  });
});
