import { armAttributePulse } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Wheel contínuo dentro da página (a cada 30 ms) até chamar o retorno (#167). O `ScrollObserver`
 * volta a `idle` 150 ms depois do último wheel, e o tween do tilt leva 0,45 s: um wheel por volta
 * do `expect.poll` passa pelo Playwright e, sob carga, deixa o intervalo passar de 150 ms, o que
 * reinicia o tween antes de ele assentar. Com o intervalo na página, a latência do teste não conta
 * (e, numa trava curta da página, o intervalo vence antes do timer de `idle`, que é agendado depois:
 * comportamento do agendador de timers, não uma garantia).
 */
async function keepWheeling(page: import('@playwright/test').Page, deltaY: number) {
  await page.evaluate((dy) => {
    const w = window as unknown as { __wheelTimer?: number };
    const fire = () =>
      window.dispatchEvent(
        new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true })
      );
    fire();
    w.__wheelTimer = window.setInterval(fire, 30);
  }, deltaY);
  return () =>
    page.evaluate(() => {
      const w = window as unknown as { __wheelTimer?: number };
      window.clearInterval(w.__wheelTimer);
    });
}

async function wheelEvent(page: import('@playwright/test').Page, deltaY: number) {
  await page.evaluate((dy) => {
    window.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: dy,
        bubbles: true,
        cancelable: true,
      })
    );
  }, deltaY);
}

/**
 * Assinatura dos pixels do canvas da flor: muda quando o quadro visível muda (#386).
 * Lê o canvas que o GifPlayback monta, sem depender de API interna dele.
 */
async function flowerCanvasSignature(page: import('@playwright/test').Page) {
  return page
    .locator('.collage__polaroid canvas.gif-playback__canvas')
    .evaluate((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d');
      const data = ctx?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
      let hash = 0;
      for (let i = 0; i < data.length; i += 1) {
        hash = (hash * 31 + data[i]) | 0;
      }
      return hash;
    });
}

test.describe('Home Collage Primitives: StarKeychain & GifPlayback', () => {
  test('should render star keychain inside scroll observer', async ({ page }) => {
    await page.goto('/');

    const chaveiro = page.locator('[data-home-chaveiro]');
    await expect(chaveiro).toBeVisible();

    const observer = page.locator('.collage__chaveiro [data-scroll-observer]');
    await expect(observer).toBeVisible();
  });

  test('should render TiltOnScroll wrappers with center pivot defaults', async ({ page }) => {
    await page.goto('/');

    const tilts = page.locator('[data-tilt-on-scroll]');
    await expect(tilts).toHaveCount(3);
    await expect(page.locator('[data-starred-label]')).toHaveCount(2);

    for (const tilt of await tilts.all()) {
      await expect(tilt).toBeVisible();
      await expect(tilt).toHaveAttribute('data-tilt-pivot', 'center');
      await expect(tilt).toHaveAttribute('data-tilt-angle', '8');
      await expect(tilt).toHaveAttribute('data-tilt-speed', '0.45');
      await expect(tilt.locator('xpath=ancestor::*[@data-scroll-observer][1]')).toHaveCount(1);
    }

    const designer = page.locator('.collage__text--designer [data-tilt-on-scroll]');
    const artista = page.locator('.collage__text--artista [data-tilt-on-scroll]');
    const pearls = page.locator('.collage__g-img [data-tilt-on-scroll]');
    await expect(designer).toBeVisible();
    await expect(artista).toBeVisible();
    await expect(pearls).toBeVisible();
    await expect(designer).toHaveAttribute('data-tilt-invert', 'false');
    await expect(artista).toHaveAttribute('data-tilt-invert', 'true');
    await expect(pearls).toHaveAttribute('data-tilt-invert', 'false');
    // StarredLabels keep opacity fade; PearlWordmark tilts without fade.
    await expect(designer).toHaveAttribute('data-tilt-fade', '0.55');
    await expect(artista).toHaveAttribute('data-tilt-fade', '0.55');
    await expect(pearls).toHaveAttribute('data-tilt-fade', '0');
    await expect(designer.locator('[data-starred-label]')).toHaveCount(1);
    await expect(artista.locator('[data-starred-label]')).toHaveCount(1);
    await expect(pearls.locator('img[src="/images/gabi-perolas-336.webp"]')).toHaveCount(1);
  });

  test('wheel scrolling on home tilts TiltOnScroll from center (smaller than chaveiro)', async ({
    page,
  }) => {
    await page.goto('/');

    const tilt = page.locator('.collage__text--artista [data-tilt-on-scroll]');
    await expect(tilt).toBeVisible();
    await expect(tilt).toHaveAttribute('data-scroll-tilt', 'idle');
    await expect(tilt).toHaveAttribute('data-tilt-bound', 'true');

    // Wheel contínuo na própria página até o tween assentar (#167); só então mede, numa amostra.
    const stopWheeling = await keepWheeling(page, 120);
    try {
      await expect
        .poll(
          () =>
            tilt.evaluate((el) => {
              // GSAP writes the var on the inline style; fall back to computed.
              const raw =
                el.style.getPropertyValue('--tilt-on-scroll-tilt').trim() ||
                getComputedStyle(el).getPropertyValue('--tilt-on-scroll-tilt').trim() ||
                '0';
              const tiltAmt = Number.parseFloat(raw);
              const transform = getComputedStyle(el).transform;
              const opacity = Number.parseFloat(getComputedStyle(el).opacity);
              const rotated = transform !== 'none' && transform !== 'matrix(1, 0, 0, 1, 0, 0)';
              // Assentado: direção `down`, tilt no fim do tween, girado e com o fade aplicado
              // (fade padrão 0.55 → opacidade ≈ 0.45 com tilt 1).
              return el.getAttribute('data-scroll-tilt') === 'down' &&
                tiltAmt >= 0.95 &&
                rotated &&
                opacity < 0.7
                ? 'tilted'
                : 'idle';
            }),
          { timeout: 8000 }
        )
        .toBe('tilted');
      // O ângulo assentado (#184), medido ainda com o wheel ligado: parado, o `idle` vem em 150 ms
      // e o tilt começa a voltar. Com `down`, o rótulo artista (`invert`) gira +8°.
      // Da matriz `matrix(a, b, c, d, …)` de uma rotação θ, θ = atan2(b, a).
      const measured = await tilt.evaluate((el) => {
        const m = getComputedStyle(el).transform.match(/^matrix\(([^,]+),\s*([^,]+),/);
        return {
          deg: m ? (Math.atan2(Number(m[2]), Number(m[1])) * 180) / Math.PI : Number.NaN,
          angle: Number(el.getAttribute('data-tilt-angle')),
          invert: el.getAttribute('data-tilt-invert') === 'true',
        };
      });
      expect(measured.angle).toBe(8);
      expect(measured.invert).toBe(true);
      expect(Math.abs(measured.deg - 8)).toBeLessThan(1);
      // Menor que o chaveiro (`ROTATION_DEG = 18` no StarKeychain).
      expect(Math.abs(measured.deg)).toBeLessThan(18);
    } finally {
      // Não deixa um erro ao parar (página fechada) esconder o erro do poll.
      await stopWheeling().catch(() => {});
    }

    // Center of the box — both axes near 50% of the element size (px values). O
    // `transform-origin` é em px de layout: compara com o tamanho de layout, não com a caixa na
    // tela, que a escala da Home (#330) encolhe em janelas menores que o quadro (#352).
    const { origin, box } = await tilt.evaluate((el) => ({
      origin: getComputedStyle(el).transformOrigin,
      box: { width: (el as HTMLElement).offsetWidth, height: (el as HTMLElement).offsetHeight },
    }));
    const [ox, oy] = origin.split(' ').map((v) => Number.parseFloat(v));
    expect(ox).toBeGreaterThan(box.width * 0.4);
    expect(ox).toBeLessThan(box.width * 0.6);
    expect(oy).toBeGreaterThan(box.height * 0.4);
    expect(oy).toBeLessThan(box.height * 0.6);
  });

  test('PearlWordmark tilts on wheel without opacity fade', async ({ page }) => {
    await page.goto('/');

    const pearls = page.locator('.collage__g-img [data-tilt-on-scroll]');
    await expect(pearls).toBeVisible();
    await expect(pearls).toHaveAttribute('data-tilt-fade', '0');
    await expect(pearls).toHaveAttribute('data-tilt-bound', 'true');

    // Wheel contínuo na própria página, como no tilt (#167, #184).
    const stopWheeling = await keepWheeling(page, 120);
    try {
      await expect
        .poll(
          async () => {
            const state = await pearls.evaluate((el) => {
              const tiltAttr = el.getAttribute('data-scroll-tilt');
              const raw =
                el.style.getPropertyValue('--tilt-on-scroll-tilt').trim() ||
                getComputedStyle(el).getPropertyValue('--tilt-on-scroll-tilt').trim() ||
                '0';
              const tiltAmt = Number.parseFloat(raw);
              const fadeRaw =
                el.style.getPropertyValue('--tilt-on-scroll-fade').trim() ||
                getComputedStyle(el).getPropertyValue('--tilt-on-scroll-fade').trim() ||
                '0';
              const fade = Number.parseFloat(fadeRaw);
              const opacity = Number.parseFloat(getComputedStyle(el).opacity);
              return {
                tiltAttr,
                tiltAmt: Number.isFinite(tiltAmt) ? tiltAmt : 0,
                fade: Number.isFinite(fade) ? fade : 0,
                opacity: Number.isFinite(opacity) ? opacity : 1,
                transform: getComputedStyle(el).transform,
              };
            });
            const rotated =
              state.transform !== 'none' && state.transform !== 'matrix(1, 0, 0, 1, 0, 0)';
            const noFade = state.fade === 0 && state.opacity > 0.95;
            return (state.tiltAttr === 'down' || state.tiltAmt > 0.5) && rotated && noFade
              ? 'tilted-opaque'
              : 'idle';
          },
          { timeout: 8000 }
        )
        .toBe('tilted-opaque');
    } finally {
      await stopWheeling().catch(() => {});
    }
  });

  test('wheel scrolling on home triggers direction flags and keychain reaction', async ({
    page,
  }) => {
    await page.goto('/');
    // O listener do wheel se liga no init da Home; um wheel antes dele não muda nada (#638). O
    // `data-home-section-bound` sai do mesmo `tryInitHome`, síncrono, depois do listener; o
    // `settleHome` inteiro esperaria também a rede ociosa, que este teste não usa.
    await expect(page.locator('[data-home-section-bound="true"]').first()).toBeAttached();

    const home = page.locator('#home-container');
    await expect(home).toHaveAttribute('data-scrolling-down', 'false');
    await expect(home).toHaveAttribute('data-scrolling-up', 'false');

    // Cada flag fica `true` só por IDLE_MS (150 ms) depois do wheel. Sob carga, a primeira leitura
    // de um `expect` chegava depois do fim do pulso e via `false` (#638). O pulso `true` → `false`
    // é observado na própria página, armado antes do wheel (#329).
    const scrollDown = await armAttributePulse(page, '#home-container', 'data-scrolling-down');
    await wheelEvent(page, 120);
    await scrollDown({ timeout: 5000 });

    const scrollUp = await armAttributePulse(page, '#home-container', 'data-scrolling-up');
    await wheelEvent(page, -120);
    await scrollUp({ timeout: 5000 });
  });

  test('retrato central usa o poster e decodifica sozinho, sem scroll (#845)', async ({ page }) => {
    await page.goto('/');

    const gifPlaybacks = page.locator('[data-gif-playback]');
    const count = await gifPlaybacks.count();
    expect(count).toBeGreaterThan(0);

    const center = page.locator('[data-home-center-portrait]');
    await expect(center).toBeVisible();
    await expect(center).toHaveAttribute('data-gif-src', '/images/gabi.webp');
    await expect(center).toHaveAttribute('src', /gabi-poster\.webp/);

    // Nenhum wheel: o retrato decodifica depois do `load`, como a flor.
    const centerPlayback = center.locator('xpath=ancestor::*[@data-gif-playback][1]');
    await expect(centerPlayback.locator('canvas.gif-playback__canvas')).toBeVisible({
      timeout: 10_000,
    });
    await expect(centerPlayback).toHaveAttribute('data-gif-playing', 'true');
  });

  test('flor da polaroid toca sozinha, sem scroll (#386)', async ({ page }) => {
    await page.goto('/');

    const flowerPlayback = page
      .locator('[data-home-right-flower]')
      .locator('xpath=ancestor::*[@data-gif-playback][1]');
    const canvas = page.locator('.collage__polaroid canvas.gif-playback__canvas');

    // Nenhum wheel: a flor decodifica depois do `load` e passa a tocar sozinha.
    await expect(canvas).toBeVisible({ timeout: 10_000 });
    await expect(flowerPlayback).toHaveAttribute('data-gif-playing', 'true');

    // Os quadros avançam e continuam avançando (flores.webp: 10 fps).
    let previous = await flowerCanvasSignature(page);
    for (let round = 0; round < 3; round += 1) {
      const before = previous;
      await expect.poll(() => flowerCanvasSignature(page), { timeout: 5000 }).not.toBe(before);
      previous = await flowerCanvasSignature(page);
    }

    // O retrato central também toca sem scroll (#845).
    const centerPlayback = page
      .locator('[data-home-center-portrait]')
      .locator('xpath=ancestor::*[@data-gif-playback][1]');
    await expect(centerPlayback).toHaveAttribute('data-gif-playing', 'true');
  });

  test('flor da polaroid toca o WebP inteiro, sem baixar nem decodificar o GIF (#545)', async ({
    page,
  }) => {
    const requested: string[] = [];
    page.on('request', (request) => requested.push(new URL(request.url()).pathname));
    await page.goto('/');

    const flowerPlayback = page
      .locator('[data-home-right-flower]')
      .locator('xpath=ancestor::*[@data-gif-playback][1]');
    const canvas = page.locator('.collage__polaroid canvas.gif-playback__canvas');
    await expect(canvas).toBeVisible({ timeout: 10_000 });
    await expect(flowerPlayback).toHaveAttribute('data-gif-playing', 'true');

    // O arquivo animado é o WebP, que o `ImageDecoder` decodifica fora da main thread; o GIF, que
    // a gifuct-js decodificava na main thread, nem é baixado.
    expect(requested).toContain('/images/flores.webp');
    expect(requested).not.toContain('/images/flores.gif');

    // Mais de duas voltas da animação (22 quadros, 2,3 s cada), lidas a cada quadro da página: o
    // quadro muda e nenhum sai vazado. O GIF tem quadros parciais, com transparência onde nada
    // muda; pintá-los por cima do canvas com `putImageData` apagava 80 a 97% da flor em 8 dos 22
    // quadros. Depois de 2,6 s a animação já deu a volta do último quadro ao 0, que no Firefox
    // entregava quadros quebrados e deixava o canvas vazio: os quadros têm de seguir mudando.
    const loop = await canvas.evaluate(async (el: HTMLCanvasElement) => {
      const ctx = el.getContext('2d');
      /** Assinatura do quadro e fração de pixels transparentes. */
      const readFrame = () => {
        const data = ctx?.getImageData(0, 0, el.width, el.height).data ?? new Uint8ClampedArray();
        let hash = 0;
        let transparent = 0;
        for (let i = 0; i < data.length; i += 4) {
          hash = (hash * 31 + (data[i] ?? 0) + (data[i + 3] ?? 0)) | 0;
          transparent += data[i + 3] === 0 ? 1 : 0;
        }
        return { hash, transparent: transparent / (data.length / 4) };
      };
      const hashes = new Set<number>();
      const lateHashes = new Set<number>();
      let maxTransparent = 0;
      const start = performance.now();
      while (performance.now() - start < 5000) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const frame = readFrame();
        hashes.add(frame.hash);
        if (performance.now() - start > 2600) {
          lateHashes.add(frame.hash);
        }
        maxTransparent = Math.max(maxTransparent, frame.transparent);
      }
      return { frames: hashes.size, lateFrames: lateHashes.size, maxTransparent };
    });
    expect(loop.frames).toBeGreaterThan(10);
    expect(loop.lateFrames).toBeGreaterThan(10);
    // Só os cantos arredondados da foto são transparentes (~2,7% do quadro).
    expect(loop.maxTransparent).toBeLessThan(0.05);

    // Pausa: o canvas fica no quadro atual, sem voltar ao poster.
    await flowerPlayback.evaluate((el: HTMLElement) => {
      el.dataset.gifPlaying = 'false';
    });
    await page.waitForTimeout(300); // espera-fixa: deixa pintar um quadro já pedido ao decodificador
    const frozen = await flowerCanvasSignature(page);
    await page.waitForTimeout(700); // espera-fixa: o objeto do teste é o quadro não mudar parado
    expect(await flowerCanvasSignature(page)).toBe(frozen);
    await expect(canvas).toBeVisible();
  });

  test('flor da polaroid fica no poster com prefers-reduced-motion (#386)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const flower = page.locator('[data-home-right-flower]');
    const flowerPlayback = flower.locator('xpath=ancestor::*[@data-gif-playback][1]');
    await expect(flower).toBeVisible();
    await page.waitForLoadState('load');
    // Passa do teto do `requestIdleCallback` (2 s) que, sem a preferência, ligaria a flor.
    await page.waitForTimeout(2500); // espera-fixa: provar que a flor não liga exige deixar o tempo passar

    await expect(flowerPlayback).toHaveAttribute('data-gif-playing', 'false');
    await expect(page.locator('.collage__polaroid canvas.gif-playback__canvas')).toHaveCount(0);
    await expect(flower).toHaveAttribute('src', /flores-poster-420\.webp/);
  });

  test('polaroid poster keeps GIF aspect ratio before decode', async ({ page }) => {
    // A flor toca sozinha (#386); com reduced motion ela fica no poster, que é o que se mede aqui.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');

    const polaroid = page.locator('.collage__polaroid');
    const flower = page.locator('[data-home-right-flower]');
    await expect(flower).toBeVisible();
    await expect(flower).toHaveAttribute('src', /flores-poster-420\.webp/);

    // No canvas yet — layout must already match 420×525 (ratio 0.8), not the
    // HTML attr box height (525px tall inside a ~150px-wide wrapper).
    await expect(polaroid.locator('canvas.gif-playback__canvas')).toHaveCount(0);

    const box = await polaroid.boundingBox();
    expect(box).toBeTruthy();
    if (!box) {
      return;
    }

    const ratio = box.width / box.height;
    expect(ratio).toBeGreaterThan(0.7);
    expect(ratio).toBeLessThan(0.9);
    // Altura do Figma (438 × 547,5, #352), no máximo com a escala 1.
    expect(box.height).toBeLessThan(560);

    const contato = page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', {
        name: /Contato/i,
      });
    await expect(contato).toBeVisible();
  });

  test('pearl wordmark keeps aspect ratio inside TiltOnScroll', async ({ page }) => {
    await page.goto('/');

    const pearls = page.locator('.collage__g-img');
    const img = pearls.locator('img[src="/images/gabi-perolas-336.webp"]');
    await expect(img).toBeVisible();
    await expect(pearls.locator('[data-tilt-on-scroll]')).toBeVisible();

    // HTML attrs are 336×208 (~1.61, o recorte do Figma, #375; a variante de 1x, #546). Without
    // width:100%/height:auto on the nested img, global max-width:100% + attr height stretches it.
    const box = await pearls.boundingBox();
    expect(box).toBeTruthy();
    if (!box) {
      return;
    }

    const ratio = box.width / box.height;
    expect(ratio).toBeGreaterThan(1.5);
    expect(ratio).toBeLessThan(1.72);
    // 334,07 × 207,16 no Figma (#375), no máximo com a escala 1.
    expect(box.height).toBeLessThan(220);

    const contato = page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: /Contato/i });
    const contatoBox = await contato.boundingBox();
    expect(contatoBox).toBeTruthy();
    if (!contatoBox) {
      return;
    }
    // Distorted pearl strip used to overlap the nav Contato link.
    expect(box.y + box.height).toBeLessThan(contatoBox.y);
  });

  test('should render RightGifStar RotateOnScroll with clockwise star speed', async ({ page }) => {
    await page.goto('/');

    const star = page.locator('.collage__star--right-gif');
    const rotate = star.locator('[data-rotate-on-scroll]');
    await expect(rotate).toBeVisible();
    await expect(rotate).toHaveAttribute('data-rotate-direction', 'clockwise');
    // Explicit star speed (half of RotateOnScroll default 0.075).
    await expect(rotate).toHaveAttribute('data-rotate-speed', '0.0375');
    await expect(rotate).toHaveAttribute('data-rotate-pivot', 'center');
    // Opt-in PixelTrail bursts while spinning (sparser than shared defaults).
    await expect(rotate).toHaveAttribute('data-rotate-pixel-trail', '');
    await expect(rotate).toHaveAttribute('data-rotate-pixel-trail-every-deg', '30');
    await expect(rotate).toHaveAttribute('data-rotate-pixel-trail-count', '3');
    await expect(rotate.locator('xpath=ancestor::*[@data-scroll-observer][1]')).toHaveCount(1);
    await expect(star.locator('img[src="/images/estrelinha-587.webp"]')).toHaveCount(1);
  });

  test('right gif star keeps crop aspect inside RotateOnScroll', async ({ page }) => {
    await page.goto('/');

    const star = page.locator('.collage__star--right-gif');
    const rotate = star.locator('[data-rotate-on-scroll]');
    await expect(rotate).toBeVisible();

    // Crop viewport is aspect-ratio 117/113 (~1.035). Wrapper must fill that
    // box (not collapse to 0×0 around the absolute-positioned artboard img).
    const box = await star.boundingBox();
    const rotateBox = await rotate.boundingBox();
    expect(box).toBeTruthy();
    expect(rotateBox).toBeTruthy();
    if (!box || !rotateBox) {
      return;
    }

    const ratio = box.width / box.height;
    expect(ratio).toBeGreaterThan(0.9);
    expect(ratio).toBeLessThan(1.2);
    expect(box.height).toBeLessThan(50);
    expect(rotateBox.width).toBeGreaterThan(box.width * 0.9);
    expect(rotateBox.height).toBeGreaterThan(box.height * 0.9);
  });

  test('wheel scrolling on home spins RightGifStar RotateOnScroll', async ({ page }) => {
    await page.goto('/');

    const rotate = page.locator('.collage__star--right-gif [data-rotate-on-scroll]');
    await expect(rotate).toBeVisible();
    await expect(rotate).toHaveAttribute('data-rotate-bound', 'true');

    // Wheel contínuo na própria página, como no tilt (#167, #184).
    const stopWheeling = await keepWheeling(page, 120);
    try {
      await expect
        .poll(
          async () => {
            const state = await rotate.evaluate((el) => {
              const rotateAttr = el.getAttribute('data-scroll-rotate');
              const transform = getComputedStyle(el).transform;
              return {
                rotateAttr,
                transform,
              };
            });
            const spun =
              state.transform !== 'none' && state.transform !== 'matrix(1, 0, 0, 1, 0, 0)';
            return state.rotateAttr === 'spinning' && spun ? 'spinning' : 'idle';
          },
          { timeout: 8000 }
        )
        .toBe('spinning');
    } finally {
      await stopWheeling().catch(() => {});
    }
  });
});
