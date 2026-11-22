import type { Page } from '@playwright/test';
import { installQuads, quadsOverlap } from './fixtures/quads';
import { expect, test } from './fixtures/test';

/**
 * Guarda do layout no celular (#302). A viewport é travada (sem rolagem da página), então o que
 * fica sobreposto ou fora da tela no celular não tem como ser lido nem tocado.
 *
 * - Páginas estáticas (`/about`, `/contato`): nenhum bloco de texto se sobrepõe a outro (caixas
 *   do texto de cada bloco) e nada interativo fica fora da tela.
 * - Listagens, Showcase, Acervo e Colagens têm layout próprio: só "nada interativo fora da tela".
 * - A Home (`/`, `/en`) encolhe a composição inteira até caber (#312): "nada interativo fora da
 *   tela" (a dica dentro da tela fica em `home-fit.spec.ts`).
 */

const VIEWPORTS = [
  { width: 393, height: 727 },
  { width: 360, height: 640 },
];

const STATIC_ROUTES = ['/about', '/contato', '/en/about', '/en/contato'];
const OWN_LAYOUT_ROUTES = [
  '/',
  '/en',
  '/branding',
  '/trabalhos',
  '/en/branding',
  '/en/trabalhos',
  '/showcase/a-leste',
  '/archive',
  '/colagens',
];

/**
 * Pares de blocos de texto visíveis cujos textos se cruzam (sem contar ancestral × descendente). O
 * texto de cada bloco é o quadrilátero dele na tela (`fixtures/quads.ts`): num bloco girado (o título
 * e os links da `/contato`, #627) o retângulo do `getClientRects` é maior que o texto e acusaria
 * vizinhos que não se tocam.
 */
async function overlappingTextBlocks(page: Page): Promise<string[]> {
  await installQuads(page);
  const blocks = await page.evaluate(() => {
    const quads = window.__gabiQuads;
    if (!quads) {
      throw new Error('sem window.__gabiQuads');
    }
    const elements = [
      ...document.querySelectorAll<HTMLElement>('main p, main li, main h1, main h2'),
    ]
      .filter((el) => !el.closest('[aria-hidden="true"], .visually-hidden'))
      .filter((el) => (el.textContent ?? '').trim() !== '');
    // Caixa do texto (não do elemento): um `li` largo não conta como sobreposição. Num título do
    // `DynamicTitle`, só a parte na fonte de display: a inicial pixelada tem uma caixa de linha bem
    // mais alta que o desenho e invade a linha de baixo de propósito.
    return elements.map((el) => ({
      label: `${el.tagName} "${(el.textContent ?? '').trim().slice(0, 30)}"`,
      quad: quads.textQuad(el.querySelector('.dynamic-title__display') ?? el),
      related: elements.map((other) => el.contains(other) || other.contains(el)),
    }));
  });
  const found: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i];
      const b = blocks[j];
      // 1 px de folga: linhas vizinhas encostam sem se cobrir.
      if (a.quad && b.quad && !a.related[j] && quadsOverlap(a.quad, b.quad, 1)) {
        found.push(`${a.label} × ${b.label}`);
      }
    }
  }
  return found;
}

/**
 * Elementos interativos visíveis fora da tela. Um elemento dentro de um contêiner que rola (o painel
 * do About, a trilha do Acervo) fica isento só no eixo em que um ancestral rola (#314): fora da tela
 * na horizontal, só um ancestral com `overflow-x` `auto`/`scroll` e conteúdo mais largo o alcança;
 * na vertical, o mesmo com `overflow-y`. Esse ancestral (o mais próximo que rola no eixo) precisa
 * estar na tela naquele eixo, e nenhum contêiner entre ele e o elemento pode recortar o elemento
 * (`overflow` diferente de `visible` sem rolar no eixo, com o elemento todo fora da caixa dele) (#438).
 * Limitação: a subida segue os pais no DOM, não o bloco de contenção; um `fixed`/`absolute` que
 * escapa do recorte de um pai sem posicionamento pode ser tratado errado.
 * O link "pular para o conteúdo" só aparece com o foco: fica de fora.
 */
async function offscreenInteractive(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    type Axis = {
      overflow: (s: CSSStyleDeclaration) => string;
      scrolls: (el: Element) => boolean;
      start: 'left' | 'top';
      end: 'right' | 'bottom';
      size: number;
    };
    const axisX: Axis = {
      overflow: (s) => s.overflowX,
      scrolls: (el) =>
        /(auto|scroll)/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth,
      start: 'left',
      end: 'right',
      size: vw,
    };
    const axisY: Axis = {
      overflow: (s) => s.overflowY,
      scrolls: (el) =>
        /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight,
      start: 'top',
      end: 'bottom',
      size: vh,
    };
    // Sobe até o ancestral mais próximo que rola no eixo: ele alcança o elemento se está na tela
    // naquele eixo. Antes dele, um contêiner que não rola no eixo e corta o elemento o esconde.
    const reachableOnAxis = (el: Element, axis: Axis) => {
      const r = el.getBoundingClientRect();
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const pr = p.getBoundingClientRect();
        if (axis.scrolls(p)) {
          return pr[axis.end] > 1 && pr[axis.start] < axis.size - 1;
        }
        // Recortado é ficar todo fora da caixa: um recorte parcial (reticências, 2 px a mais)
        // ainda deixa o elemento alcançável.
        const clipped =
          axis.overflow(getComputedStyle(p)) !== 'visible' &&
          (r[axis.end] <= pr[axis.start] + 1 || r[axis.start] >= pr[axis.end] - 1);
        if (clipped) {
          return false;
        }
      }
      return false;
    };
    // Cada eixo em que o elemento sai da tela precisa ser alcançável rolando naquele eixo.
    const reachableByScroll = (el: Element) => {
      const r = el.getBoundingClientRect();
      const outX = r.left < -1 || r.right > vw + 1;
      const outY = r.top < -1 || r.bottom > vh + 1;
      return (!outX || reachableOnAxis(el, axisX)) && (!outY || reachableOnAxis(el, axisY));
    };
    return [
      ...document.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])'
      ),
    ]
      .filter((el) => !el.matches('.skip-link'))
      .filter((el) => !el.closest('[aria-hidden="true"], [inert]'))
      .filter((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0;
      })
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1;
      })
      .filter((el) => !reachableByScroll(el))
      .map((el) => {
        const r = el.getBoundingClientRect();
        const text = (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 30);
        return `${el.tagName}.${el.className} "${text}" [${Math.round(r.left)}, ${Math.round(r.top)}, ${Math.round(r.right)}, ${Math.round(r.bottom)}]`;
      });
  });
}

/** Dois parágrafos iguais girados 45°, um `offset` px abaixo do outro (#627). */
function rotatedFixture(offset: number) {
  const block = (top: number) =>
    `<p style="position:absolute;left:40px;top:${top}px;margin:0;font:16px/20px monospace;white-space:nowrap;transform:rotate(45deg)">texto girado de exemplo</p>`;
  return `<main style="position:relative;height:600px">${block(100)}${block(100 + offset)}</main>`;
}

test.describe('guarda de texto sobreposto com blocos girados (#627)', () => {
  test('não acusa blocos girados que só se cruzam no retângulo que os contém', async ({ page }) => {
    // 40 px abaixo, a 45°: ~28 px de distância entre as linhas, mais que a altura do texto.
    await page.setContent(rotatedFixture(40));
    expect(await overlappingTextBlocks(page)).toEqual([]);
  });

  test('acusa blocos girados que se cobrem de verdade', async ({ page }) => {
    await page.setContent(rotatedFixture(8));
    expect(await overlappingTextBlocks(page)).toHaveLength(1);
  });
});

test.describe('guarda de elemento fora da tela (#314)', () => {
  test.use({ viewport: VIEWPORTS[0] });

  // Contêiner que rola só na vertical (como o painel do About): um link que transborda na
  // horizontal fica inalcançável e tem de ser acusado; o que está abaixo da dobra, não.
  const fixture = (overflowX: string) => `
    <main>
      <div style="height: 200px; overflow-y: auto; overflow-x: ${overflowX};">
        <div style="height: 2000px; width: 3000px; position: relative;">
          <a id="right" href="#" style="position: absolute; left: 2000px; top: 10px;">direita</a>
          <a id="below" href="#" style="position: absolute; left: 10px; top: 1500px;">abaixo</a>
        </div>
      </div>
    </main>`;

  test('acusa o link fora na horizontal num contêiner que rola só na vertical', async ({
    page,
  }) => {
    await page.setContent(fixture('hidden'));
    const found = await offscreenInteractive(page);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('"direita"');
  });

  test('isenta o link fora na horizontal num contêiner que rola na horizontal', async ({
    page,
  }) => {
    await page.setContent(fixture('auto'));
    expect(await offscreenInteractive(page)).toEqual([]);
  });

  // #438: rolar só alcança o elemento se o contêiner que rola está na tela e nenhum contêiner no
  // meio o recorta. A meta viewport fixa a largura da tela como no site; o contêiner fora da tela
  // fica à esquerda porque, à direita, alargaria o documento e o `isMobile` esticaria a viewport.
  const VIEWPORT_META = '<meta name="viewport" content="width=device-width, initial-scale=1">';

  test('acusa o link num contêiner que rola mas está fora da tela', async ({ page }) => {
    await page.setContent(`
      ${VIEWPORT_META}
      <main>
        <div style="position: absolute; left: -1000px; top: 10px; width: 200px; overflow-x: auto;">
          <div style="width: 3000px; position: relative; height: 40px;">
            <a href="#" style="position: absolute; left: 10px; top: 10px;">longe</a>
          </div>
        </div>
      </main>`);
    const found = await offscreenInteractive(page);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('"longe"');
  });

  // Contêiner que rola na horizontal, na tela, com um recorte (`overflow: hidden`) no meio.
  const clipFixture = (clipWidth: string) => `
    ${VIEWPORT_META}
    <main>
      <div style="width: 300px; overflow-x: auto;">
        <div style="width: 3000px; height: 40px;">
          <div style="width: ${clipWidth}; height: 40px; overflow: hidden; position: relative;">
            <a href="#" style="position: absolute; left: 1000px; top: 10px;">recortado</a>
          </div>
        </div>
      </div>
    </main>`;

  test('acusa o link recortado por um contêiner entre ele e o que rola', async ({ page }) => {
    await page.setContent(clipFixture('200px'));
    const found = await offscreenInteractive(page);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('"recortado"');
  });

  test('isenta o link dentro de um contêiner com overflow: hidden que não o recorta', async ({
    page,
  }) => {
    await page.setContent(clipFixture('2000px'));
    expect(await offscreenInteractive(page)).toEqual([]);
  });
});

for (const viewport of VIEWPORTS) {
  test.describe(`layout no celular ${viewport.width} × ${viewport.height} (#302)`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });
    test.skip(({ browserName }) => browserName === 'firefox', 'o Firefox não aceita isMobile');

    for (const route of STATIC_ROUTES) {
      test(`${route}: nenhum texto sobreposto e nada interativo fora da tela`, async ({ page }) => {
        await page.goto(route);
        await page.evaluate(() => document.fonts.ready);
        expect(await overlappingTextBlocks(page)).toEqual([]);
        expect(await offscreenInteractive(page)).toEqual([]);
      });
    }

    for (const route of OWN_LAYOUT_ROUTES) {
      test(`${route}: nada interativo fora da tela`, async ({ page }) => {
        await page.goto(route);
        await page.evaluate(() => document.fonts.ready);
        expect(await offscreenInteractive(page)).toEqual([]);
      });
    }
  });
}
