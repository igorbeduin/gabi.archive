import type { Locator, Page } from '@playwright/test';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #649: a região do `<filter>` de cada HaloTitle sai do `-100%` / `300%` do SSR (nove vezes a área
 * do título, que a GPU filtrava a cada hover das listas) e fica justa ao que o filtro desenha: a
 * caixa do halo mais o raio do dilate, 3σ do blur, a tinta que vaza (`HALO_FILTER_INK_EM`) e 2 px.
 * Vale para todo HaloTitle visível: listas, menu da flor (NavDrawer) e HomeNav.
 */
const INK_EM = 0.25;

/**
 * Limiar do IoU em 1280 × 720 (#719): medido no Chromium em 03/12/2026, 0,969 no /branding (com o
 * halo ~0,44 px abaixo) e 0,988 no /trabalhos, menos uma folga. Um deslocamento de até meio pixel é
 * arredondamento da base da letra pequena, não um canvas fora do lugar; por isso o deslocamento
 * tolerado nessa tela é 0,75 px (o dy medido, 0,438, ficava colado no teto de 0,5). O teste
 * continua pegando um canvas deslocado por px inteiros.
 */
const IOU_1280 = 0.96;

type Region = {
  attrs: string[];
  margins: number[];
  minPad: number;
  maxPad: number;
};

/** Região de cada HaloTitle com caixa, em px de layout, e a folga que ela deve ter. */
async function readRegions(page: Page): Promise<Region[]> {
  return page.locator('[data-halo-title]').evaluateAll(
    (roots, inkEm) =>
      roots.flatMap((root) => {
        const halo = root.querySelector<HTMLElement>('.halo-title__halo');
        const filter = root.querySelector('filter');
        const morph = root.querySelector('feMorphology');
        const blur = root.querySelector('feGaussianBlur');
        const sample = root.querySelector<HTMLElement>('.halo-title__halo .dynamic-title__display');
        if (!halo || !filter || !morph || !blur || !sample || halo.offsetWidth === 0) {
          return [];
        }
        const w = halo.offsetWidth;
        const h = halo.offsetHeight;
        const attr = (name: string) => filter.getAttribute(name) ?? '';
        const radius = Number(morph.getAttribute('radius'));
        const std = Number(blur.getAttribute('stdDeviation'));
        const fontSize = Number.parseFloat(getComputedStyle(sample).fontSize);
        const x = -Number(attr('x')) * w;
        const y = -Number(attr('y')) * h;
        return [
          {
            attrs: ['x', 'y', 'width', 'height'].map(attr),
            // Folga de cada lado: esquerda, topo, direita, base.
            margins: [x, y, Number(attr('width')) * w - w - x, Number(attr('height')) * h - h - y],
            minPad: radius + 3 * std,
            maxPad: radius + 3 * std + inkEm * fontSize + 2 + 1,
          },
        ];
      }),
    INK_EM
  );
}

async function expectTightRegions(page: Page, minCount: number) {
  // O script sincroniza no `document.fonts.ready` e de novo em 100 e 400 ms.
  await expect
    .poll(
      async () =>
        (await readRegions(page)).filter((r) => !r.attrs.some((a) => a.endsWith('%'))).length
    )
    .toBeGreaterThanOrEqual(minCount);
  const regions = await readRegions(page);
  expect(regions.length).toBeGreaterThanOrEqual(minCount);
  for (const region of regions) {
    expect(region.attrs.join(' '), 'região ainda a do SSR').not.toContain('%');
    for (const margin of region.margins) {
      expect(margin).toBeGreaterThanOrEqual(region.minPad);
      expect(margin).toBeLessThanOrEqual(region.maxPad);
    }
  }
}

test.describe('Região do filtro do halo justa (#649)', () => {
  for (const path of ['/branding', '/trabalhos'] as const) {
    test(`${path}: os halos dos títulos da lista têm a região justa`, async ({ page }) => {
      await page.goto(path);
      await settlePage(page);
      await expect(page.locator('.video-hover-trigger')).toHaveCount(3);
      await expectTightRegions(page, 3);
    });
  }

  test('menu da flor aberto: os halos do NavDrawer têm a região justa', async ({ page }) => {
    await page.goto('/branding');
    await settlePage(page);
    await page.locator('.nav-trigger').first().click();
    await expect(page.locator('.nav-drawer__link .halo-title').first()).toBeVisible();
    await expectTightRegions(page, 6);
  });

  test.describe('Home', () => {
    test.skip(({ isMobile }) => isMobile, 'o menu da Home no celular é outro layout');

    test('os halos do HomeNav têm a região justa', async ({ page }) => {
      await page.goto('/');
      await settlePage(page);
      await expectTightRegions(page, 6);
    });
  });
});

/** Estado do halo estático de cada título da lista: canvas, tamanho e filtro do `__halo`. */
async function readStaticHalos(page: Page) {
  return page.locator('.video-hover-trigger [data-halo-title]').evaluateAll((roots) =>
    roots.map((root) => {
      const halo = root.querySelector<HTMLElement>('.halo-title__halo');
      const canvas = root.querySelector<HTMLCanvasElement>('.halo-title__halo .halo-title__static');
      const rect = canvas?.getBoundingClientRect();
      return {
        ready: root.hasAttribute('data-halo-static-ready'),
        filter: halo ? getComputedStyle(halo).filter : '',
        textVisibility: getComputedStyle(
          root.querySelector('.halo-title__halo .dynamic-title') as Element
        ).visibility,
        backing: canvas ? [canvas.width, canvas.height] : null,
        css: rect ? [rect.width, rect.height] : null,
        dpr: window.devicePixelRatio,
      };
    })
  );
}

// #649: os títulos das listas mostram o halo como imagem estática (canvas no DPR do dispositivo),
// sem o filtro SVG ao vivo; os halos dos menus continuam com o filtro.
test.describe('Halo estático nas listas (#649)', () => {
  for (const path of ['/branding', '/trabalhos'] as const) {
    test(`${path}: cada título da lista tem o halo num canvas, sem filtro ao vivo`, async ({
      page,
    }) => {
      await page.goto(path);
      await settlePage(page);
      await expect(page.locator('.video-hover-trigger [data-halo-static-ready]')).toHaveCount(3);
      for (const halo of await readStaticHalos(page)) {
        expect(halo.filter).toBe('none');
        expect(halo.textVisibility).toBe('hidden');
        const [bw, bh] = halo.backing ?? [0, 0];
        const [cw, ch] = halo.css ?? [0, 0];
        expect(bw).toBeGreaterThan(0);
        // Um pixel do canvas por pixel de tela.
        expect(Math.abs(bw - cw * halo.dpr)).toBeLessThan(1);
        expect(Math.abs(bh - ch * halo.dpr)).toBeLessThan(1);
      }

      // Os halos fora das listas (menu) seguem com o filtro ao vivo.
      const others = await page
        .locator('[data-halo-title]')
        .evaluateAll((roots) =>
          roots
            .filter((root) => !root.closest('.video-hover-trigger'))
            .map(
              (root) => getComputedStyle(root.querySelector('.halo-title__halo') as Element).filter
            )
        );
      expect(others.length).toBeGreaterThan(0);
      for (const filter of others) {
        expect(filter).toMatch(/^url\(/);
      }
    });
  }

  test.describe('com DPR 2', () => {
    test.use({ deviceScaleFactor: 2 });

    test('/branding: o canvas do halo é desenhado em 2×', async ({ page }) => {
      await page.goto('/branding');
      await settlePage(page);
      await expect(page.locator('.video-hover-trigger [data-halo-static-ready]')).toHaveCount(3);
      for (const halo of await readStaticHalos(page)) {
        expect(halo.dpr).toBe(2);
        const [bw] = halo.backing ?? [0];
        const [cw] = halo.css ?? [0];
        expect(Math.abs(bw - cw * 2)).toBeLessThan(1);
      }
    });
  });
});

const STATIC_HALO = '.video-hover-trigger [data-halo-static-ready]';

/** Largura do canvas do 1º halo estático da lista, em pixels do backing store. */
const firstCanvasWidth = (page: Page) =>
  page
    .locator('.video-hover-trigger .halo-title__static')
    .first()
    .evaluate((canvas: HTMLCanvasElement) => canvas.width);

/**
 * Silhueta do halo estático contra a do filtro ao vivo, no mesmo título e na mesma tela (DPR 1):
 * máscara do canvas (alpha ≥ 128) × recorte do `__halo` com o filtro ao vivo (sem
 * `data-halo-static-ready`, canvas escondido), num fundo preto, sem a tinta do título e sem os
 * outros títulos. Devolve as áreas, a interseção e o deslocamento dos centroides.
 */
async function compareSilhouettes(page: Page, title: Locator) {
  await page.addStyleTag({
    content: `*{transition:none!important;animation:none!important}
      *{background:transparent!important} html{background:#000!important}
      #global-bg-video,.halo-title__fill,.project-card__number{visibility:hidden!important}
      .video-hover-trigger .project-card__title .halo-title__halo{opacity:1!important}`,
  });
  // Só este título: os halos vizinhos entrariam no recorte.
  await title.evaluate((root) => {
    for (const other of document.querySelectorAll<HTMLElement>('.video-hover-trigger')) {
      if (!other.contains(root)) {
        other.style.visibility = 'hidden';
      }
    }
  });
  const box = await title.evaluate((root) => {
    const canvas = root.querySelector<HTMLCanvasElement>('.halo-title__static');
    if (!canvas) {
      throw new Error('sem canvas do halo estático');
    }
    const r = canvas.getBoundingClientRect();
    const data = (canvas.getContext('2d') as CanvasRenderingContext2D).getImageData(
      0,
      0,
      canvas.width,
      canvas.height
    ).data;
    const mask = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < mask.length; i++) {
      mask[i] = data[i * 4 + 3] >= 128 ? 1 : 0;
    }
    (window as unknown as { __staticMask: Uint8Array }).__staticMask = mask;
    return { x: r.x, y: r.y, width: canvas.width, height: canvas.height };
  });
  // Filtro ao vivo no lugar do canvas.
  await title.evaluate((root) => {
    root.removeAttribute('data-halo-static-ready');
    (root.querySelector('.halo-title__static') as HTMLElement).style.display = 'none';
  });
  await expect(title.locator('.halo-title__halo')).toHaveCSS('filter', /^url\(/);
  const shot = await page.screenshot({ clip: box });
  return page.evaluate(
    async ({ png, width, height }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const ctx = new OffscreenCanvas(width, height).getContext(
        '2d'
      ) as OffscreenCanvasRenderingContext2D;
      ctx.drawImage(img, 0, 0);
      const live = ctx.getImageData(0, 0, width, height).data;
      const stat = (window as unknown as { __staticMask: Uint8Array }).__staticMask;
      const sum = { s: 0, l: 0, both: 0, sx: 0, sy: 0, lx: 0, ly: 0 };
      for (let i = 0; i < stat.length; i++) {
        const x = i % width;
        const y = Math.floor(i / width);
        const l = live[i * 4] + live[i * 4 + 1] + live[i * 4 + 2] >= 3 * 128 ? 1 : 0;
        sum.s += stat[i];
        sum.l += l;
        sum.both += stat[i] & l;
        sum.sx += stat[i] * x;
        sum.sy += stat[i] * y;
        sum.lx += l * x;
        sum.ly += l * y;
      }
      return {
        staticArea: sum.s,
        liveArea: sum.l,
        iou: sum.both / (sum.s + sum.l - sum.both || 1),
        dx: sum.s && sum.l ? sum.sx / sum.s - sum.lx / sum.l : Number.NaN,
        dy: sum.s && sum.l ? sum.sy / sum.s - sum.ly / sum.l : Number.NaN,
      };
    },
    { png: shot.toString('base64'), width: box.width, height: box.height }
  );
}

test.describe('Conteúdo e redesenho do halo estático (#649)', () => {
  test.skip(({ isMobile }) => isMobile, 'as listas do desktop');

  // A letra da lista é 58 px do quadro (#719): 58 px em 1920 × 1080 e ~39 px em 1280 × 720. A borda
  // com antialiasing pesa mais no IoU quanto menor a letra, então o limiar acompanha a tela.
  const SILHOUETTE_VIEWPORTS = [
    { width: 1920, height: 1080, minIou: 0.97, maxShift: 0.5 },
    { width: 1280, height: 720, minIou: IOU_1280, maxShift: 0.75 },
  ];
  for (const { minIou, maxShift, ...viewport } of SILHOUETTE_VIEWPORTS) {
    for (const path of ['/branding', '/trabalhos'] as const) {
      test(`${path} em ${viewport.width} × ${viewport.height}: a silhueta do canvas é a do filtro ao vivo`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await settlePage(page);
        await expect(page.locator(STATIC_HALO)).toHaveCount(3);
        // Locator pelo título, não pela marca de pronto, que o teste tira no meio.
        const title = page.locator('.video-hover-trigger [data-halo-title]').first();
        const result = await compareSilhouettes(page, title);
        test.info().annotations.push({ type: 'silhueta', description: JSON.stringify(result) });
        expect(result.staticArea, 'canvas vazio').toBeGreaterThan(1000);
        // Só o antialiasing da borda difere: um canvas vazio dá 0, um deslocado de 3 px fica abaixo.
        expect(result.iou).toBeGreaterThan(minIou);
        expect(Math.abs(result.dx)).toBeLessThan(maxShift);
        expect(Math.abs(result.dy)).toBeLessThan(maxShift);
      });
    }
  }

  test('/branding: o canvas é redesenhado quando a tela muda de tamanho', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/branding');
    await settlePage(page);
    await expect(page.locator(STATIC_HALO)).toHaveCount(3);
    const before = await firstCanvasWidth(page);
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect.poll(() => firstCanvasWidth(page)).not.toBe(before);
    // E a largura nova é a da caixa nova: um pixel do canvas por pixel de tela.
    for (const halo of await readStaticHalos(page)) {
      expect(Math.abs((halo.backing?.[0] ?? 0) - (halo.css?.[0] ?? 0))).toBeLessThan(1);
    }
  });

  test.describe('troca de DPR', () => {
    test.skip(
      ({ browserName }) => browserName !== 'chromium',
      'troca de DPR via CDP, só no Chromium'
    );

    // O Chromium não avisa o `matchMedia` nem dispara `resize` quando o DPR muda por CDP (só o
    // zoom de verdade avisa). O teste guarda os ouvintes de `(resolution: …)` que a página registra,
    // com a query de cada um, e os chama depois da troca, como o navegador faria.
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
        const store = window as unknown as {
          __dprListeners: { query: string; listener: EventListener }[];
        };
        store.__dprListeners = [];
        const original = window.matchMedia.bind(window);
        window.matchMedia = (query: string) => {
          const list = original(query);
          if (query.includes('resolution')) {
            const add = list.addEventListener.bind(list);
            list.addEventListener = ((type: string, listener: EventListener, options?: never) => {
              if (type === 'change') {
                store.__dprListeners.push({ query, listener });
              }
              add(type, listener, options);
            }) as typeof list.addEventListener;
          }
          return list;
        };
      });
    });

    test('/branding: o canvas é redesenhado no DPR novo', async ({ page }) => {
      type Store = { __dprListeners: { query: string; listener: EventListener }[] };
      const queries = () =>
        page.evaluate(() =>
          (window as unknown as Store).__dprListeners.map(({ query }) => ({
            query,
            matches: matchMedia(query).matches,
          }))
        );
      await page.setViewportSize({ width: 1920, height: 1080 });
      await page.goto('/branding');
      await settlePage(page);
      await expect(page.locator(STATIC_HALO)).toHaveCount(3);
      const before = await firstCanvasWidth(page);
      // A página escuta a saída do DPR atual (1), e a query bate antes da troca.
      expect(await queries()).toEqual([{ query: '(resolution: 1dppx)', matches: true }]);

      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1920,
        height: 1080,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await expect.poll(() => page.evaluate(() => window.devicePixelRatio)).toBe(2);
      // Depois da troca, a mesma query deixa de bater: é aí que o navegador avisaria.
      expect(await queries()).toEqual([{ query: '(resolution: 1dppx)', matches: false }]);
      await page.evaluate(() => {
        for (const { listener } of (window as unknown as Store).__dprListeners.splice(0)) {
          listener(new Event('change'));
        }
      });
      await expect.poll(() => firstCanvasWidth(page)).toBeGreaterThan(before * 1.9);
      for (const halo of await readStaticHalos(page)) {
        expect(Math.abs((halo.backing?.[0] ?? 0) - (halo.css?.[0] ?? 0) * 2)).toBeLessThan(1);
      }
      // E a página volta a escutar, agora a saída do DPR novo.
      expect(await queries()).toEqual([{ query: '(resolution: 2dppx)', matches: true }]);
    });
  });
});

/** Estado de volta ao filtro ao vivo de cada título da lista. */
async function readLiveFallback(page: Page) {
  return page.locator('.video-hover-trigger [data-halo-title]').evaluateAll((roots) =>
    roots.map((root) => ({
      ready: root.hasAttribute('data-halo-static-ready'),
      canvas: root.querySelector('.halo-title__static') !== null,
      filter: getComputedStyle(root.querySelector('.halo-title__halo') as Element).filter,
      textVisibility: getComputedStyle(
        root.querySelector('.halo-title__halo .dynamic-title') as Element
      ).visibility,
    }))
  );
}

/** Todos os títulos da lista com o filtro ao vivo: sem canvas, sem marca e o texto do halo visível. */
async function expectLiveFilter(page: Page) {
  const states = await readLiveFallback(page);
  expect(states).toHaveLength(3);
  for (const state of states) {
    expect(state.ready).toBe(false);
    expect(state.canvas).toBe(false);
    expect(state.filter).toMatch(/^url\(/);
    expect(state.textVisibility).toBe('visible');
  }
}

// #649: sem o que o halo estático precisa, ou quando o desenho falha, fica o filtro SVG ao vivo.
test.describe('Halo estático: volta ao filtro ao vivo (#649)', () => {
  test.skip(({ isMobile }) => isMobile, 'as listas do desktop');

  test('sem ctx.filter (Safari antes do 18), fica o filtro ao vivo', async ({ page }) => {
    await page.addInitScript(() => {
      delete (CanvasRenderingContext2D.prototype as { filter?: string }).filter;
    });
    await page.goto('/branding');
    await settlePage(page);
    await expect
      .poll(() => page.evaluate(() => 'filter' in CanvasRenderingContext2D.prototype))
      .toBe(false);
    // O script sincroniza no `fonts.ready` e de novo em 100 e 400 ms: a região justa prova que rodou.
    await expect
      .poll(async () =>
        page.locator('.video-hover-trigger [data-halo-title] filter').first().getAttribute('width')
      )
      .not.toContain('%');
    await expectLiveFilter(page);
  });

  test('sem fontBoundingBoxAscent (Firefox antes do 116), fica o filtro ao vivo', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      delete (TextMetrics.prototype as { fontBoundingBoxAscent?: number }).fontBoundingBoxAscent;
    });
    await page.goto('/branding');
    await settlePage(page);
    await expect
      .poll(async () =>
        page.locator('.video-hover-trigger [data-halo-title] filter').first().getAttribute('width')
      )
      .not.toContain('%');
    await expectLiveFilter(page);
  });

  test('com um ctx.filter que aceita o url() e não desenha, fica o filtro ao vivo', async ({
    page,
  }) => {
    // O valor é guardado e devolvido, mas o filtro nunca chega ao desenho: o canvas sairia só com
    // os glifos pretos. As leituras de pixels são contadas: a falha não pode ser refeita a cada sync.
    await page.addInitScript(() => {
      const counter = window as unknown as { __pixelReads: number };
      counter.__pixelReads = 0;
      const getImageData = CanvasRenderingContext2D.prototype.getImageData;
      CanvasRenderingContext2D.prototype.getImageData = function (
        this: CanvasRenderingContext2D,
        ...args: Parameters<typeof getImageData>
      ) {
        counter.__pixelReads++;
        return getImageData.apply(this, args);
      } as typeof getImageData;
      const values = new WeakMap<object, string>();
      Object.defineProperty(CanvasRenderingContext2D.prototype, 'filter', {
        configurable: true,
        get() {
          return values.get(this) ?? 'none';
        },
        set(value: string) {
          values.set(this, value);
        },
      });
    });
    await page.goto('/branding');
    await settlePage(page);
    await expect
      .poll(async () =>
        page.locator('.video-hover-trigger [data-halo-title] filter').first().getAttribute('width')
      )
      .not.toContain('%');
    await expectLiveFilter(page);

    // Novos syncs com a mesma chave (o `loadingdone` sem fonte dos títulos sincroniza na hora, sem
    // mudar a chave): nenhuma leitura de pixels a mais.
    const reads = () =>
      page.evaluate(() => (window as unknown as { __pixelReads: number }).__pixelReads);
    const before = await reads();
    expect(before).toBeGreaterThan(0);
    await page.evaluate(() => {
      for (let i = 0; i < 3; i++) {
        document.fonts.dispatchEvent(new Event('loadingdone'));
      }
    });
    expect(await reads()).toBe(before);
    await expectLiveFilter(page);
  });

  test('um redesenho que falha tira o canvas velho e volta ao filtro ao vivo', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/branding');
    await settlePage(page);
    await expect(page.locator(STATIC_HALO)).toHaveCount(3);
    // Depois do primeiro desenho, o `drawImage` deixa de desenhar: no redesenho do resize (pelo
    // ResizeObserver), o resultado não cresce sobre os glifos, e a conferência de pixels recusa.
    await page.evaluate(() => {
      CanvasRenderingContext2D.prototype.drawImage = () => {};
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.locator(STATIC_HALO)).toHaveCount(0);
    await expectLiveFilter(page);
  });
});
