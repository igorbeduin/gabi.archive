import { expect, test } from '@playwright/test';

test.describe('Showcase Route', () => {
  test('should render leticia-piercer case with content layer data', async ({ page }) => {
    const response = await page.goto('/showcase/leticia-piercer');

    expect(response?.status()).toBe(200);

    // M6-04: a tela tipográfica de 100dvh sumiu — o case abre direto na
    // mídia. O <h1> permanece só para hierarquia (visually-hidden).
    // Playwright trata o clip de 1px do .visually-hidden como "visible";
    // o que importa é a classe + a ausência do header de 100dvh.
    const title = page.locator('h1.visually-hidden');
    await expect(title).toHaveText('Leticila Piercer');
    await expect(page.locator('.showcase-layout__header')).toHaveCount(0);
    await expect(page.locator('h1.showcase-layout__title')).toHaveCount(0);

    const mediaItems = page.locator('.showcase-media');
    await expect(mediaItems).toHaveCount(3);
    await expect(mediaItems.first()).toBeInViewport();

    const images = page.locator('.showcase-media__image');
    await expect(images).toHaveCount(3);

    const video = page.locator('.showcase-media__video');
    await expect(video).toHaveCount(0);
  });

  /**
   * O teste acima passava mesmo quando a rota estava quebrada: os três blocos
   * existiam no DOM, recortados pelo `overflow: hidden` do `body` e
   * inalcançáveis. Presença no DOM não é evidência de que algo é visível.
   */
  test('should scroll vertically and reach the last media block', async ({ page }) => {
    await page.goto('/showcase/leticia-piercer');

    const scroller = page.locator('.showcase-layout');

    const { clientHeight, scrollHeight } = await scroller.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    }));

    expect(scrollHeight).toBeGreaterThan(clientHeight);

    /**
     * `.showcase-media` usa `content-visibility: auto` com
     * `contain-intrinsic-size: auto 100vw 56.25vw` como estimativa de
     * altura (16:9) enquanto o bloco está fora da tela. Depois que o item 5
     * da M6-03 passou a informar `width`/`height` reais no `<img>` (item
     * 7.20), o primeiro bloco (proporção ~1:1, mais alto que o 16:9
     * estimado) resolve a altura verdadeira assim que carrega — mas os
     * blocos ainda não revelados continuam usando a estimativa até ficarem
     * próximos da viewport. Um único `scrollTo(scrollHeight)` captura um
     * `scrollHeight` desatualizado, porque revelar o bloco final também
     * altera a altura total. Rolar em passos até o valor estabilizar é a
     * forma correta de alcançar o fim de um contêiner
     * `content-visibility: auto`.
     */
    let previousScrollHeight = -1;
    let currentScrollHeight = scrollHeight;

    for (let i = 0; i < 10 && previousScrollHeight !== currentScrollHeight; i++) {
      previousScrollHeight = currentScrollHeight;
      await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
      // `content-visibility: auto` reavalia o `contain-intrinsic-size` de
      // forma assíncrona (ligada ao ciclo de intersection observer interno
      // do navegador) — ler `scrollHeight` no mesmo tick do `scrollTo` pega
      // o valor de antes da reavaliação. Sob carga (suíte inteira, mais
      // contenção de CPU), isso já foi o suficiente para deixar o loop
      // "estabilizar" cedo demais.
      await page.waitForTimeout(150);
      currentScrollHeight = await scroller.evaluate((el) => el.scrollHeight);
    }

    await expect(page.locator('.showcase-media').last()).toBeInViewport();
  });
});
