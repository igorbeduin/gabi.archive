import { CONTACT_LINKS_MAX, CONTACT_SITE_LABEL_MAX } from '@gabi/catalog';
import type { Page } from '@playwright/test';
import { CONTACT_LINKS_PATH, LONG_SITE_LABEL } from './fixtures/contact-links.mjs';
import { installQuads, type Point, type Quad, quadsOverlap } from './fixtures/quads';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #627 — a `/contato` é a composição girada da página 16 do portfólio: título e links girados, links
 * na diagonal alternada, rosa sobre preto puro, branco no hover e no foco (página 17). As medidas
 * estão em px do quadro de 1920 × 1080 do PDF.
 *
 * A quantidade de links muda com o `site.json` que o servidor do fixture serve (`contact-links.mjs`),
 * no mesmo build: é a prova de que o admin muda a página sem redeploy. A troca vale para o servidor
 * inteiro; por isso esta spec é o projeto `contato-variants` do `playwright.config.ts`, que roda em
 * série e antes de todos os outros projetos, e cada teste volta ao fixture no fim.
 */

// Um teste depois do outro, num worker só (o projeto não é `fullyParallel`): a troca é do servidor
// inteiro. `default`, e não `serial`, para uma falha não pular os testes seguintes.
test.describe.configure({ mode: 'default' });

const CATALOG = 'http://localhost:4399';

/**
 * Troca os contatos do fixture: `count` links; com `siteLabel`, sites com ele e o e-mail, mais os
 * Instagrams de `instagrams` (campos do `contact`), nas primeiras posições.
 */
async function setContactLinks(
  count: number | null,
  siteLabel?: string,
  instagrams: string[] = [],
  labels = false,
  email?: string
): Promise<void> {
  const params = new URLSearchParams();
  if (email !== undefined) {
    params.set('email', email);
  }
  if (count !== null) {
    params.set('links', String(count));
  }
  if (labels) {
    params.set('labels', '1');
  }
  if (siteLabel !== undefined) {
    params.set('siteLabel', siteLabel);
  }
  if (instagrams.length > 0) {
    params.set('instagrams', instagrams.join(','));
  }
  const query = params.size > 0 ? `?${params}` : '';
  const res = await fetch(`${CATALOG}${CONTACT_LINKS_PATH}${query}`);
  expect(res.status, 'troca dos contatos do fixture').toBe(204);
}

test.afterEach(async () => {
  await setContactLinks(null);
});

/** Abre `path` com o `site.json` servido com `count` links (ver `setContactLinks`). */
async function gotoContato(
  page: Page,
  path: string,
  count: number,
  siteLabel?: string,
  instagrams?: string[],
  labels = false
): Promise<void> {
  await setContactLinks(count, siteLabel, instagrams, labels);
  await page.goto(path);
  await settlePage(page);
  await installQuads(page);
}

type LinkGeometry = {
  quad: Quad;
  /** A faixa da área de clique (`::after`), girada com o link. */
  hitQuad: Quad;
  hitHeight: number;
  angle: number;
  star: { center: Point; angle: number; height: number };
  /** Do fim da caixa da estrela (a ponta direita) ao começo do rótulo, sem giro. */
  labelGap: number;
  /** O rótulo inteiro aparece (sem reticências). */
  labelWhole: boolean;
};
type ContactGeometry = { title: { quad: Quad; angle: number }; links: LinkGeometry[] };

/**
 * A geometria da `/contato` na tela: quadriláteros girados (`fixtures/quads.ts`), giros pelo
 * `atan2(b, a)` da matriz do `transform` (o da estrela soma o do link, em que ela gira) e o centro
 * da estrela pelo retângulo dela, que tem o mesmo centro da caixa girada.
 */
async function contactGeometry(page: Page): Promise<ContactGeometry> {
  return page.evaluate(() => {
    const quads = window.__gabiQuads;
    if (!quads) {
      throw new Error('sem window.__gabiQuads');
    }
    const degrees = (el: Element) => {
      const value = getComputedStyle(el).transform;
      const m = new DOMMatrix(value === 'none' ? undefined : value);
      return (Math.atan2(m.b, m.a) * 180) / Math.PI;
    };
    const title = document.querySelector('.contato-card__title') as HTMLElement;
    const links = [...document.querySelectorAll<HTMLElement>('.contato-card__link')].map((link) => {
      const star = link.querySelector('svg.contato-card__star') as SVGSVGElement;
      const label = link.querySelector('.contato-card__label') as HTMLElement;
      const starBox = star.getBoundingClientRect();
      // Vão e altura com o link e a estrela retos.
      const saved = [link.style.transform, star.style.transform];
      link.style.transform = 'none';
      star.style.transform = 'none';
      // Até o começo do texto: a folga da tinta (#712) fica no `padding` do rótulo.
      const textLeft =
        label.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(label).paddingLeft);
      const labelGap = textLeft - star.getBoundingClientRect().right;
      const starHeight = star.getBoundingClientRect().height;
      [link.style.transform, star.style.transform] = saved;
      const hitHeight = Number.parseFloat(getComputedStyle(link, '::after').height);
      return {
        quad: quads.elementQuad(link),
        hitQuad: quads.elementQuad(link, hitHeight),
        hitHeight,
        angle: degrees(link),
        star: {
          center: [starBox.left + starBox.width / 2, starBox.top + starBox.height / 2] as Point,
          angle: degrees(link) + degrees(star),
          height: starHeight,
        },
        labelGap,
        labelWhole: label.scrollWidth <= label.clientWidth + 1,
      };
    });
    return { title: { quad: quads.elementQuad(title), angle: degrees(title) }, links };
  });
}

const center = (quad: Quad): Point => [
  quad.reduce((sum, [x]) => sum + x, 0) / quad.length,
  quad.reduce((sum, [, y]) => sum + y, 0) / quad.length,
];

const PINK = 'rgb(255, 198, 247)';
const WHITE = 'rgb(255, 255, 255)';

function expectNear(actual: number, expected: number, tolerance: number, what: string) {
  expect(
    Math.abs(actual - expected),
    `${what}: ${actual} (esperado ${expected} ± ${tolerance})`
  ).toBeLessThanOrEqual(tolerance);
}

test.describe('/contato como a página 16 do portfólio, em 1920 × 1080 (#627)', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('2 links (Instagram e Email): título e links nas posições e giros do PDF', async ({
    page,
  }) => {
    await gotoContato(page, '/contato', 2);
    await expect(page.locator('.contato-card__label')).toHaveText(['Instagram', 'Email']);
    const { title, links } = await contactGeometry(page);
    expect(links).toHaveLength(2);

    expectNear(title.angle, -7.5, 0.5, 'giro do título');
    const [titleX, titleY] = center(title.quad);
    expectNear(titleX, 560, 15, 'x do centro do título');
    expectNear(titleY, 530, 15, 'y do centro do título');
    const titleSize = await page
      .locator('.contato-card__title')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expectNear(titleSize, 129.7, 129.7 * 0.05, 'letra do título');

    const [first, last] = links;
    expectNear(first.angle, 5.9, 0.5, 'giro do 1º rótulo');
    expectNear(first.star.angle, 10.5, 1, 'giro da 1ª estrela');
    // As âncoras do PDF, espalhadas (#715): o 1º 32 px acima, o último 15 % mais longe na diagonal.
    expectNear(first.star.center[0], 1464, 15, 'x da 1ª estrela');
    expectNear(first.star.center[1], 392, 15, 'y da 1ª estrela');
    expectNear(last.angle, -7.5, 0.5, 'giro do último rótulo');
    expectNear(last.star.angle, -7.5, 0.5, 'giro da última estrela');
    expectNear(last.star.center[0], 1218, 15, 'x da última estrela');
    expectNear(last.star.center[1], 682, 15, 'y da última estrela');
    for (const [i, link] of links.entries()) {
      // A ponta direita da estrela fica 17–19 px antes do rótulo (± 5).
      expect(link.labelGap, `vão estrela–rótulo do link ${i + 1}`).toBeGreaterThanOrEqual(12);
      expect(link.labelGap, `vão estrela–rótulo do link ${i + 1}`).toBeLessThanOrEqual(24);
      expectNear(link.star.height, 68, 6, `altura da estrela ${i + 1}`);
      expect(link.hitHeight, `área de clique do link ${i + 1}`).toBeGreaterThanOrEqual(44);
    }

    const type = await page
      .locator('.contato-card__label')
      .first()
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return {
          size: Number.parseFloat(style.fontSize),
          family: style.fontFamily,
          weight: style.fontWeight,
          spacing: Number.parseFloat(style.letterSpacing) / Number.parseFloat(style.fontSize),
        };
      });
    expectNear(type.size, 57.5, 57.5 * 0.05, 'letra do rótulo');
    expect(type.family).toContain('Archivo Narrow');
    expect(type.weight).toBe('400');
    expectNear(type.spacing, -0.075, 0.002, 'letter-spacing do rótulo (em)');
  });

  test('rosa sobre preto puro; o link em hover ou foco fica branco, os outros não', async ({
    page,
  }) => {
    await gotoContato(page, '/contato', 2);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
    await expect(page.locator('.contato-card__title')).toHaveCSS('color', PINK);
    const links = page.locator('.contato-card__link');
    const colors = (i: number) =>
      links.nth(i).evaluate((el) => ({
        label: getComputedStyle(el.querySelector('.contato-card__label') as Element).color,
        star: getComputedStyle(el.querySelector('svg') as Element).fill,
      }));
    expect(await colors(0)).toEqual({ label: PINK, star: PINK });
    expect(await colors(1)).toEqual({ label: PINK, star: PINK });

    await links.nth(0).hover();
    expect(await colors(0)).toEqual({ label: WHITE, star: WHITE });
    expect(await colors(1)).toEqual({ label: PINK, star: PINK });

    // Foco de teclado: o Tab põe a página no modo teclado, e o foco vai para o último link.
    await page.mouse.move(0, 0);
    await page.keyboard.press('Tab');
    await links.nth(1).focus();
    expect(await links.nth(1).evaluate((el) => el.matches(':focus-visible'))).toBe(true);
    expect(await colors(1)).toEqual({ label: WHITE, star: WHITE });
    expect(await colors(0)).toEqual({ label: PINK, star: PINK });
    const outline = await links.nth(1).evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        width: Number.parseFloat(style.outlineWidth),
        style: style.outlineStyle,
        color: style.outlineColor,
      };
    });
    expect(outline.width).toBeGreaterThanOrEqual(2);
    expect(outline.style).toBe('solid');
    // Branco sobre preto: contraste 21:1.
    expect(outline.color).toBe(WHITE);
  });

  test('3 links (a produção): giros +5,9°, −7,5°, −7,5°, o do meio na diagonal', async ({
    page,
  }) => {
    await gotoContato(page, '/contato', 3);
    await expect(page.locator('.contato-card__label')).toHaveText([
      'Instagram',
      'Instagram do estúdio',
      'Email',
    ]);
    const { links } = await contactGeometry(page);
    expect(links.map((link) => Math.round(link.angle * 10) / 10)).toEqual([5.9, -7.5, -7.5]);
    const [first, middle, last] = links.map((link) => link.star.center);
    // As âncoras espalhadas (#715).
    expectNear(first[0], 1464, 15, 'x da 1ª estrela');
    expectNear(first[1], 392, 15, 'y da 1ª estrela');
    expectNear(last[0], 1218, 15, 'x da última estrela');
    expectNear(last[1], 682, 15, 'y da última estrela');
    // Na reta entre as duas, e entre elas.
    const expectedX =
      first[0] + ((middle[1] - first[1]) * (last[0] - first[0])) / (last[1] - first[1]);
    expectNear(middle[0], expectedX, 3, 'x da estrela do meio na diagonal');
    expect(middle[1]).toBeGreaterThan(first[1]);
    expect(middle[1]).toBeLessThan(last[1]);
  });

  test('o mesmo build muda a página quando o site.json muda (sem redeploy)', async ({ page }) => {
    await gotoContato(page, '/contato', 2);
    const two = await contactGeometry(page);
    await gotoContato(page, '/contato', 3);
    const three = await contactGeometry(page);
    expect(two.links).toHaveLength(2);
    expect(three.links).toHaveLength(3);
    // O 2º link era o último (na âncora do "Email"); com 3, ele sobe para o meio da diagonal.
    expect(three.links[1].star.center[1]).toBeLessThan(two.links[1].star.center[1] - 30);
  });

  test('5 links (o fixture): o 1º 32 px mais alto e os links 15 % mais separados (#715)', async ({
    page,
  }) => {
    await gotoContato(page, '/contato', 5);
    const { title, links } = await contactGeometry(page);
    const stars = links.map((link) => link.star.center);
    // Antes (HEAD 3dc49df): 1º em y = 424 e 503 px do 1º ao último.
    expectNear(stars[0][0], 1464, 8, 'x da 1ª estrela');
    expectNear(stars[0][1], 392, 8, 'y da 1ª estrela');
    expectNear(stars[4][1] - stars[0][1], 503 * 1.15, 8, 'do 1º ao último');
    // Nada encosta, nada sai da tela.
    expectApart([
      { name: 'título', quad: title.quad },
      ...links.map((link, i) => ({ name: `link ${i + 1}`, quad: link.quad })),
    ]);
    for (const [i, link] of links.entries()) {
      expectInside(link.quad, { width: 1920, height: 1080 }, `link ${i + 1}`);
    }
  });

  test('1 link: na âncora do "Email", subindo', async ({ page }) => {
    await gotoContato(page, '/contato', 1);
    const { links } = await contactGeometry(page);
    expect(links).toHaveLength(1);
    expectNear(links[0].angle, -7.5, 0.5, 'giro');
    expectNear(links[0].star.center[0], 1250, 15, 'x da estrela');
    expectNear(links[0].star.center[1], 676, 15, 'y da estrela');
  });
});

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 657 },
  { width: 1280, height: 560 },
  { width: 1024, height: 768 },
  // Celular deitado.
  { width: 932, height: 430 },
  { width: 844, height: 390 },
  { width: 393, height: 727 },
  { width: 360, height: 640 },
];

/** Os cantos ficam dentro da tela. */
function expectInside(quad: Quad, viewport: { width: number; height: number }, what: string) {
  for (const [x, y] of quad) {
    expect(x, `${what} dentro da tela (x)`).toBeGreaterThanOrEqual(-0.5);
    expect(x, `${what} dentro da tela (x)`).toBeLessThanOrEqual(viewport.width + 0.5);
    expect(y, `${what} dentro da tela (y)`).toBeGreaterThanOrEqual(-0.5);
    expect(y, `${what} dentro da tela (y)`).toBeLessThanOrEqual(viewport.height + 0.5);
  }
}

/** Nenhum par se sobrepõe. */
function expectApart(shapes: { name: string; quad: Quad }[]) {
  for (const [i, shape] of shapes.entries()) {
    for (const other of shapes.slice(i + 1)) {
      expect(quadsOverlap(shape.quad, other.quad), `${shape.name} x ${other.name}`).toBe(false);
    }
  }
}

/** O botão da flor do menu, como quadrilátero (#364). */
async function flowerQuad(page: Page): Promise<Quad> {
  const box = await page.locator('#nav-trigger').boundingBox();
  if (!box) {
    throw new Error('sem a flor do menu');
  }
  return [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x + box.width, box.y + box.height],
    [box.x, box.y + box.height],
  ];
}

/**
 * Os controles do canto no celular em retrato (#903): com a flor embaixo, são eles que o título não
 * pode alcançar. Nas outras telas a área da flor já guarda essa altura.
 */
async function cornerQuads(page: Page, viewport: { width: number; height: number }) {
  if (viewport.width > 768 || viewport.width > viewport.height) {
    return [];
  }
  const boxes = await page
    .locator('.global-return :is(a, button):visible')
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  expect(boxes.length).toBeGreaterThan(0);
  return boxes.map(({ left, right, top, bottom }, i) => ({
    name: `controle do canto ${i + 1}`,
    quad: [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ] as Quad,
  }));
}

test.describe('/contato cabe na tela travada sem nada encostar (#540, #627)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of VIEWPORTS) {
      // 4 links: um site com rótulo longo do admin; 8: o máximo garantido, com rótulos longos.
      for (const count of [4, 5, 8]) {
        test(`${path} em ${viewport.width} × ${viewport.height} com ${count} links`, async ({
          page,
        }) => {
          await page.setViewportSize(viewport);
          await gotoContato(page, path, count);
          if (count === 4) {
            await expect(page.locator('.contato-card__label').nth(2)).toHaveText(LONG_SITE_LABEL);
          }
          const { title, links } = await contactGeometry(page);
          expect(links).toHaveLength(count);

          const shapes = [
            { name: 'flor do menu', quad: await flowerQuad(page) },
            ...(await cornerQuads(page, viewport)),
            { name: 'título', quad: title.quad },
            ...links.map((link, i) => ({ name: `link ${i + 1}`, quad: link.quad })),
          ];
          expectApart(shapes);
          for (const shape of shapes) {
            expectInside(shape.quad, viewport, shape.name);
          }
          for (const [i, link] of links.entries()) {
            expect(link.labelWhole, `rótulo do link ${i + 1} inteiro, sem reticências`).toBe(true);
            // WCAG 2.5.8: 24 px, sem invadir a área de clique do vizinho.
            expect(link.hitHeight, `área de clique do link ${i + 1}`).toBeGreaterThanOrEqual(24);
          }
          expectApart(
            links.map((link, i) => ({ name: `área de clique ${i + 1}`, quad: link.hitQuad }))
          );

          const metrics = await page.evaluate(() => {
            const card = document.querySelector('.contato-card') as HTMLElement;
            return {
              client: document.documentElement.clientHeight,
              scroll: document.documentElement.scrollHeight,
              cardScroll: card.scrollHeight,
              cardClient: card.clientHeight,
            };
          });
          expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1);
          expect(metrics.cardScroll).toBeLessThanOrEqual(metrics.cardClient + 1);
        });
      }
    }
  }
});

/**
 * Rótulo de site com `CONTACT_SITE_LABEL_MAX` caracteres, de um texto realista (minúsculas e
 * acento, sem espaço no corte: "Portfólio de"). As letras largas no limite têm o teste da #714, no
 * fim deste arquivo.
 */
const SITE_LABEL_AT_LIMIT = [...'Portfólio de ilustração']
  .slice(0, CONTACT_SITE_LABEL_MAX)
  .join('');

/**
 * A letra de cada rótulo em relação à do PDF e se ele aparece inteiro. No quadro (telas deitadas), a
 * letra do link dividida pela escala da lista (`--links-scale`) é a letra do PDF na tela; nas listas
 * do celular, a do link é a letra da lista, que não diminui por rótulo.
 */
async function labelLetters(
  page: Page
): Promise<{ text: string; letter: number; whole: boolean }[]> {
  return page.evaluate(() => {
    const list = document.querySelector('.contato-card__links') as HTMLElement;
    const scale = Number.parseFloat(list.style.getPropertyValue('--links-scale'));
    return [...document.querySelectorAll<HTMLElement>('.contato-card__link')].map((link) => {
      const label = link.querySelector('.contato-card__label') as HTMLElement;
      const framed = getComputedStyle(link.parentElement as Element).position === 'absolute';
      const linkSize = Number.parseFloat(getComputedStyle(link).fontSize);
      const labelSize = Number.parseFloat(getComputedStyle(label).fontSize);
      return {
        text: label.textContent ?? '',
        letter: labelSize / (framed ? linkSize / scale : linkSize),
        whole: label.scrollWidth <= label.clientWidth + 1,
      };
    });
  });
}

/** Letra ≥ 70 % do PDF (0,005 de folga: o navegador arredonda a letra) e nenhum rótulo cortado. */
function expectReadable(labels: { text: string; letter: number; whole: boolean }[], what: string) {
  for (const [i, label] of labels.entries()) {
    const name = `${what}, rótulo ${i + 1} (${label.text})`;
    expect(label.letter, `letra do ${name}`).toBeGreaterThanOrEqual(0.7 - 0.005);
    expect(label.whole, `${name} inteiro, sem reticências`).toBe(true);
  }
}

test.describe('/contato com o máximo de contatos do admin e rótulos no limite (#630, #714)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of VIEWPORTS) {
      test(`${path} em ${viewport.width} × ${viewport.height}: letra ≥ 70 % e nenhum rótulo cortado`, async ({
        page,
      }) => {
        expect([...SITE_LABEL_AT_LIMIT.trim()]).toHaveLength(CONTACT_SITE_LABEL_MAX);
        await page.setViewportSize(viewport);
        // Só sites antes do e-mail: o rótulo do admin em todas as posições, inclusive as que a
        // diagonal encurta (o pior caso).
        await gotoContato(page, path, CONTACT_LINKS_MAX, SITE_LABEL_AT_LIMIT);
        const labels = page.locator('.contato-card__label');
        await expect(labels).toHaveCount(CONTACT_LINKS_MAX);
        await expect(labels.first()).toHaveText(SITE_LABEL_AT_LIMIT);
        await expect(labels.nth(CONTACT_LINKS_MAX - 2)).toHaveText(SITE_LABEL_AT_LIMIT);
        expectReadable(await labelLetters(page), `${CONTACT_LINKS_MAX} links`);
      });
    }
  }
});

/**
 * Combinações de mais de um Instagram: a de pior caso (pessoal e archive põe "Instagram do archive",
 * o rótulo fixo mais longo, na 2ª posição, a que a diagonal encurta) em todas as telas; as outras só
 * em 1920 × 1080, onde a letra no quadro é a mesma das outras telas deitadas.
 */
const WORST_INSTAGRAMS = ['instagram', 'archiveInstagram'];
const OTHER_INSTAGRAMS = [
  ['instagram', 'studioInstagram'],
  ['archiveInstagram', 'studioInstagram'],
  ['instagram', 'archiveInstagram', 'studioInstagram'],
];

test.describe('/contato com mais de um Instagram e o máximo do admin (#630, #714)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of VIEWPORTS) {
      const combos =
        viewport.width === 1920 ? [WORST_INSTAGRAMS, ...OTHER_INSTAGRAMS] : [WORST_INSTAGRAMS];
      test(`${path} em ${viewport.width} × ${viewport.height}: "Instagram do archive" e "do estúdio" com letra ≥ 70 % e inteiros`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        for (const instagrams of combos) {
          await gotoContato(page, path, CONTACT_LINKS_MAX, SITE_LABEL_AT_LIMIT, instagrams);
          const labels = await labelLetters(page);
          expect(labels).toHaveLength(CONTACT_LINKS_MAX);
          // Os rótulos fixos estão lá (o 2º é sempre um deles, na posição que a diagonal encurta).
          expect(labels[1]?.text).toMatch(/Instagram/);
          expectReadable(labels, `${CONTACT_LINKS_MAX} links com ${instagrams.join(' + ')}`);
        }
      });
    }
  }
});

/**
 * #714 — o rótulo de cada Instagram e do e-mail vem do admin, em PT e EN; vazio, a página usa o
 * padrão do idioma. O mesmo build lê o `site.json` trocado (`CONTACT_LABELS` do fixture) e depois o
 * fixture sem rótulos: o admin muda os rótulos sem deploy.
 */
test.describe('rótulos dos contatos vindos do admin (#714)', () => {
  test.use({ viewport: { width: 1280, height: 657 } });

  for (const [path, custom, fallback] of [
    [
      '/contato',
      ['@s2gabi', 'Instagram do archive', 'Estúdio', 'Site', 'Email'],
      ['Instagram', 'Instagram do archive', 'Instagram do estúdio', 'Site', 'Email'],
    ],
    [
      '/en/contato',
      ['@s2gabi', 'Archive Instagram', 'Studio', 'Site', '<i>Mail'],
      ['Instagram', 'Archive Instagram', 'Studio Instagram', 'Site', 'Email'],
    ],
  ] as const) {
    test(`${path}: o rótulo do admin no idioma da página e, vazio, o padrão`, async ({ page }) => {
      const labels = page.locator('.contato-card__label');
      await setContactLinks(5, undefined, [], true);
      await page.goto(path);
      await expect(labels).toHaveText([...custom]);
      // Os links continuam os dos campos: só o nome muda.
      await expect(page.locator('[data-contact-link="studioInstagram"]')).toHaveAttribute(
        'href',
        'https://instagram.com/PLACEHOLDER_estudio'
      );
      // O e-mail abre a caixinha com o endereço (#713), sem `mailto:`.
      await expect(page.locator('[data-contact-email-address]')).toHaveText('gabi@example.com');
      // Marcação no rótulo é texto, nunca HTML.
      await expect(page.locator('.contato-card__label i')).toHaveCount(0);
      // Cada rótulo inteiro, sem reticências.
      for (const label of await labels.all()) {
        expect(
          await label.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          `${await label.textContent()} inteiro`
        ).toBe(true);
      }

      // O `site.json` sem os rótulos, no mesmo build: os padrões voltam.
      await setContactLinks(5);
      await page.reload();
      await expect(labels).toHaveText([...fallback]);
    });
  }
});

/**
 * #714 — o limite do rótulo subiu para 12 (14 desde a #779, no teste seguinte), para caber o
 * Instagram pessoal ("@s2gabbriela"), e o de contatos baixou para `CONTACT_LINKS_MAX` (7). Com o
 * máximo de contatos e rótulos no limite, de texto real, em todas as posições: nenhum rótulo
 * cortado, nada encosta, tudo dentro da tela e a letra no piso de 70 % ou acima, nas telas da #712.
 * Registra a letra de cada posição.
 */
// Rótulos reais, e os 12 caracteres só de letras largas (#745): a largura vem do glifo da Archivo
// Narrow, não de uma média por caractere.
const LABELS_AT_NEW_LIMIT = ['@s2gabriela', '@s2studio', 'Portfólio de', 'MAMÃE ESTUDI'];
const WIDE_LABELS = ['W'.repeat(12), 'M'.repeat(12)];
const CLIP_VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1512, height: 982 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
];

test.describe('/contato com o máximo de contatos e rótulos de 12 caracteres (#714)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of CLIP_VIEWPORTS) {
      for (const label of [...LABELS_AT_NEW_LIMIT, ...WIDE_LABELS]) {
        test(`${path} em ${viewport.width} × ${viewport.height}, ${CONTACT_LINKS_MAX} links "${label}": inteiros e sem encostar`, async ({
          page,
        }, testInfo) => {
          await page.setViewportSize(viewport);
          // Os sites e também o e-mail (a 7ª posição, com o giro de −7,5° e, no celular, a ponta
          // do zigue-zague) com o rótulo do admin no limite.
          await gotoContato(page, path, CONTACT_LINKS_MAX, label, [], true);
          await expect(page.locator('.contato-card__label')).toHaveText(
            Array(CONTACT_LINKS_MAX).fill(label)
          );
          await expect(page.locator('[data-contact-link="email"]')).toHaveCount(1);
          const letters = await labelLetters(page);
          const { title, links } = await contactGeometry(page);
          expect(links).toHaveLength(CONTACT_LINKS_MAX);
          testInfo.annotations.push({
            type: 'letra',
            description: JSON.stringify(letters.map((l) => Math.round(l.letter * 1000) / 1000)),
          });
          const shapes = [
            { name: 'flor do menu', quad: await flowerQuad(page) },
            ...(await cornerQuads(page, viewport)),
            { name: 'título', quad: title.quad },
            ...links.map((link, i) => ({ name: `link ${i + 1}`, quad: link.quad })),
          ];
          expectApart(shapes);
          for (const shape of shapes) {
            expectInside(shape.quad, viewport, shape.name);
          }
          expectReadable(letters, `${CONTACT_LINKS_MAX} links "${label}"`);
          expectApart(
            links.map((link, i) => ({ name: `área de clique ${i + 1}`, quad: link.hitQuad }))
          );
        });
      }
    }
  }
});

/**
 * #779 — o limite do rótulo subiu para 14 caracteres, para caber o @ do estúdio ("@s2studio_____",
 * com 5 sublinhados). Com o máximo de contatos e todos os rótulos com até 14 caracteres (os reais,
 * com o pessoal "@s2gabbriela", e o pior caso de letras largas, #745), nas telas da #714 e mais
 * 1920 × 1080, 375 × 812 e 360 × 640: nada encosta, nenhum rótulo é cortado, a letra fica no piso
 * de 70 % ou acima (no quadro; nas listas do celular a letra não diminui por rótulo) e a página não
 * rola para o lado. Os 14 ficam escritos aqui, e não pelo `CONTACT_SITE_LABEL_MAX`, para o teste
 * falhar com o limite de antes.
 */
const LABELS_AT_779_LIMIT = ['@s2studio_____', '@s2gabbriela', 'W'.repeat(14), 'M'.repeat(14)];
const VIEWPORTS_779 = [
  { width: 1920, height: 1080 },
  { width: 375, height: 812 },
  { width: 360, height: 640 },
  ...CLIP_VIEWPORTS,
];

test.describe('/contato com o máximo de contatos e rótulos de 14 caracteres (#779)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of VIEWPORTS_779) {
      for (const label of LABELS_AT_779_LIMIT) {
        test(`${path} em ${viewport.width} × ${viewport.height}, ${CONTACT_LINKS_MAX} links "${label}": inteiros, sem encostar e sem rolar para o lado`, async ({
          page,
        }, testInfo) => {
          expect([...label].length).toBeLessThanOrEqual(14);
          // Falha conhecida, aceita pelo dono por ora (09/12/2026, #779: valem só os links reais,
          // que passam aqui; repensar se entrarem links novos). A 360 × 640, 7 rótulos só de letras
          // largas empurram o título para cima, sobre a flor do menu. Já falhava com 12 "W" antes
          // da #779 (título 10 px dentro da flor; com 14 "W", 24 px); 12 "M" passava e 14 "M" não.
          // Com a flor embaixo (#903) a mesma falta de altura aparece no título sobre o "voltar" ("M")
          // e no último link sobre a flor ("W").
          test.fail(
            viewport.width === 360 && viewport.height === 640 && /^[WM]+$/.test(label),
            '7 rótulos largos não cabem entre o canto e a flor a 360 × 640 (#779)'
          );
          await page.setViewportSize(viewport);
          await gotoContato(page, path, CONTACT_LINKS_MAX, label, [], true);
          await expect(page.locator('.contato-card__label')).toHaveText(
            Array(CONTACT_LINKS_MAX).fill(label)
          );
          const letters = await labelLetters(page);
          const { title, links } = await contactGeometry(page);
          expect(links).toHaveLength(CONTACT_LINKS_MAX);
          testInfo.annotations.push({
            type: 'letra',
            description: JSON.stringify(letters.map((l) => Math.round(l.letter * 1000) / 1000)),
          });
          const shapes = [
            { name: 'flor do menu', quad: await flowerQuad(page) },
            ...(await cornerQuads(page, viewport)),
            { name: 'título', quad: title.quad },
            ...links.map((link, i) => ({ name: `link ${i + 1}`, quad: link.quad })),
          ];
          expectApart(shapes);
          for (const shape of shapes) {
            expectInside(shape.quad, viewport, shape.name);
          }
          expectReadable(letters, `${CONTACT_LINKS_MAX} links "${label}"`);
          expectApart(
            links.map((link, i) => ({ name: `área de clique ${i + 1}`, quad: link.hitQuad }))
          );
          const sideways = await page.evaluate(() => {
            const doc = document.documentElement;
            const card = document.querySelector('.contato-card') as HTMLElement;
            window.scrollBy(200, 0);
            card.scrollBy(200, 0);
            return {
              docOverflow: doc.scrollWidth - doc.clientWidth,
              scrollX: window.scrollX,
              cardScrollLeft: card.scrollLeft,
            };
          });
          expect(sideways, 'sem rolagem lateral').toEqual({
            docOverflow: 0,
            scrollX: 0,
            cardScrollLeft: 0,
          });
        });
      }
    }
  }
});

/**
 * #779 com a #776 — no celular mais estreito (320 × 568), com o máximo de contatos e 14 "W" em
 * todos os rótulos, a caixinha do e-mail aberta fica dentro da lista e da tela, e a página não rola
 * para o lado.
 */
test('/contato em 320 × 568 com 14 "W" em todos os rótulos: a caixinha aberta dentro da lista (#779, #776)', async ({
  page,
}) => {
  const label = 'W'.repeat(14);
  await page.setViewportSize({ width: 320, height: 568 });
  await gotoContato(page, '/contato', CONTACT_LINKS_MAX, label, [], true);
  await expect(page.locator('.contato-card__label')).toHaveText(
    Array(CONTACT_LINKS_MAX).fill(label)
  );
  await page.locator('[data-contact-link="email"]').click();
  const box = page.locator('[data-contact-email-box]');
  await expect(box).toBeVisible();
  await nextFrames(page);
  const m = await box.evaluate((node) => {
    const el = node as HTMLElement;
    const list = el.closest('.contato-card__links') as HTMLElement;
    const card = el.closest('.contato-card') as HTMLElement;
    const doc = document.scrollingElement as HTMLElement;
    window.scrollBy(200, 0);
    card.scrollBy(200, 0);
    return {
      box: el.getBoundingClientRect().toJSON() as DOMRect,
      list: list.getBoundingClientRect().toJSON() as DOMRect,
      docOverflow: doc.scrollWidth - doc.clientWidth,
      scrollX: window.scrollX,
      cardScrollLeft: card.scrollLeft,
    };
  });
  expect(m.box.left, 'dentro da lista à esquerda').toBeGreaterThanOrEqual(m.list.left - 1);
  expect(m.box.right, 'dentro da lista à direita').toBeLessThanOrEqual(m.list.right + 1);
  expect(m.box.left, 'dentro da tela').toBeGreaterThanOrEqual(0);
  expect(m.box.right, 'dentro da tela').toBeLessThanOrEqual(320);
  expect(m.box.top, 'dentro da tela').toBeGreaterThanOrEqual(-0.5);
  expect(m.box.bottom, 'dentro da tela').toBeLessThanOrEqual(568.5);
  expect(
    { docOverflow: m.docOverflow, scrollX: m.scrollX, cardScrollLeft: m.cardScrollLeft },
    'sem rolagem lateral'
  ).toEqual({ docOverflow: 0, scrollX: 0, cardScrollLeft: 0 });
  for (const letter of await labelLetters(page)) {
    expect(letter.whole, `${letter.text} inteiro`).toBe(true);
  }
});

/**
 * #713 — o e-mail abre, logo abaixo dele, a caixinha rosa com o endereço e o botão de copiar. Com o
 * máximo de contatos (o e-mail é sempre o último, o mais baixo), a caixinha aberta, com o aviso mais
 * longo, fica inteira na tela e dentro do card (que tem `overflow: hidden`). A composição fechada
 * não muda (nada é reservado embaixo): sem espaço, a lista inteira sobe só o necessário ao abrir
 * (decisão do dono, opção B) e volta ao fechar. Nenhum link sai pelo topo.
 */
const EMAIL_BOX_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1024, height: 768 },
  { width: 800, height: 500 },
];

/** Espera dois quadros: o `ResizeObserver` e o `resize` da caixinha já rodaram. */
const nextFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );

/**
 * Desde a #776 a caixinha tem uma linha só e cabe embaixo do "Email" mesmo com 7 links: os casos
 * reais, com até 7 links, não precisam mais subir a lista nem rolar o card. O mecanismo continua
 * valendo para quando ela não cabe, e, para prová-lo, o teste a deixa mais alta, com `fraction` da altura da tela (`min-height`, que muda a caixa de conteúdo que
 * o `ResizeObserver` da caixinha observa, e ele mede de novo).
 */
const tallEmailBox = async (page: Page, fraction: number) => {
  await page.locator('[data-contact-email-box]').evaluate((el, f) => {
    (el as HTMLElement).style.minHeight = `${Math.round(window.innerHeight * f)}px`;
  }, fraction);
  await nextFrames(page);
};

/** As caixas (sem giro: o retângulo que contém cada um) dos links, na ordem. */
const linkRects = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.contato-card__link')].map(
      (link) => link.getBoundingClientRect().toJSON() as DOMRect
    )
  );

test.describe(`/contato com ${CONTACT_LINKS_MAX} links: a caixinha do e-mail inteira na tela (#713)`, () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of EMAIL_BOX_VIEWPORTS) {
      test(`${path} em ${viewport.width} × ${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await gotoContato(page, path, CONTACT_LINKS_MAX, LABELS_AT_NEW_LIMIT[0], [], true);
        const closed = await linkRects(page);
        await page.locator('[data-contact-link="email"]').click();
        const box = page.locator('[data-contact-email-box]');
        await expect(box).toBeVisible();
        await expect(box.locator('[data-contact-email-copy]')).toBeVisible();
        // O aviso mais longo (o do endereço selecionado), para medir a caixinha no maior tamanho.
        await box.evaluate((el) => {
          const copy = el.querySelector('[data-contact-email-copy]') as HTMLElement;
          const status = el.querySelector('[data-contact-email-status]') as HTMLElement;
          status.textContent = copy.dataset.selected ?? '';
        });
        await nextFrames(page);
        const { rect, card, copyTarget } = await box.evaluate((el) => {
          const hit = getComputedStyle(
            el.querySelector('[data-contact-email-copy]') as HTMLElement,
            '::after'
          );
          return {
            rect: el.getBoundingClientRect().toJSON() as DOMRect,
            card: (el.closest('.contato-card') as HTMLElement)
              .getBoundingClientRect()
              .toJSON() as DOMRect,
            copyTarget: Math.min(Number.parseFloat(hit.width), Number.parseFloat(hit.height)),
          };
        });
        expect(rect.left, 'esquerda').toBeGreaterThanOrEqual(Math.max(0, card.left) - 0.5);
        expect(rect.top, 'topo').toBeGreaterThanOrEqual(Math.max(0, card.top) - 0.5);
        expect(rect.right, 'direita').toBeLessThanOrEqual(
          Math.min(viewport.width, card.right) + 0.5
        );
        expect(rect.bottom, 'fundo').toBeLessThanOrEqual(
          Math.min(viewport.height, card.bottom) + 0.5
        );
        if (viewport.width < 568) {
          // Alvo de toque de 44 px no celular, como o resto do card: desde a #776 o botão visível
          // tem 24 px, e a área de toque invisível (`::after`) é que tem os 44.
          expect(copyTarget).toBeGreaterThanOrEqual(44);
        }
        // A lista sobe inteira (o mesmo tanto para todos os links, que não se cruzam) e nenhum link
        // sai pelo topo.
        const open = await linkRects(page);
        const shift = closed[0].top - open[0].top;
        expect(shift, 'a lista só sobe').toBeGreaterThanOrEqual(-0.5);
        for (const [i, link] of open.entries()) {
          expect(link.top, `link ${i + 1} dentro da tela`).toBeGreaterThanOrEqual(-0.5);
          expect(closed[i].top - link.top, `link ${i + 1} sobe junto`).toBeCloseTo(shift, 0);
          expect(link.left, `link ${i + 1} não anda para o lado`).toBeCloseTo(closed[i].left, 0);
        }
        if (viewport.width < 568) {
          // No celular, o título fica em cima da lista: nenhum link sobe por cima dele.
          const title = await page
            .locator('.contato-card__title')
            .evaluate((el) => el.getBoundingClientRect().bottom);
          expect(open[0].top, 'link 1 abaixo do título').toBeGreaterThanOrEqual(title - 0.5);
        }
      });
    }
  }

  test('fechar a caixinha devolve a lista ao lugar de antes', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoContato(page, '/contato', CONTACT_LINKS_MAX, LABELS_AT_NEW_LIMIT[0], [], true);
    const before = await linkRects(page);
    const email = page.locator('[data-contact-link="email"]');
    await email.click();
    await expect(page.locator('[data-contact-email-box]')).toBeVisible();
    await tallEmailBox(page, 0.2);
    const open = await linkRects(page);
    // Em 1440 × 900, com 7 links e a caixinha alta, ela não cabe embaixo: a lista sobe.
    expect(before[0].top - open[0].top).toBeGreaterThan(1);
    await email.click();
    await expect(page.locator('[data-contact-email-box]')).toBeHidden();
    await nextFrames(page);
    const after = await linkRects(page);
    for (const [i, link] of after.entries()) {
      expect(link.top, `link ${i + 1}`).toBeCloseTo(before[i].top, 1);
      expect(link.left, `link ${i + 1}`).toBeCloseTo(before[i].left, 1);
    }
  });
});

/**
 * #713 — 7 links num celular pequeno (320 × 568) ou deitado (844 × 390) e a caixinha alta (desde a
 * #776 ela tem uma linha só, e o teste a alonga, ver `tallEmailBox`): nem com a lista subindo ela
 * cabe. Só nesse estado o card ganha rolagem e a caixinha vem à vista, com o endereço
 * selecionável (decisão do dono); fechar volta ao topo e tira a rolagem.
 */
test.describe('/contato com 7 links sem espaço: o card rola até a caixinha (#713)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 844, height: 390 },
    ]) {
      test(`${path} em ${viewport.width} × ${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await gotoContato(page, path, CONTACT_LINKS_MAX, LABELS_AT_NEW_LIMIT[0], [], true);
        const card = page.locator('.contato-card');
        const scrollState = () =>
          card.evaluate((el) => ({
            overflow: getComputedStyle(el).overflowY,
            top: el.scrollTop,
            pageTop: document.scrollingElement?.scrollTop ?? 0,
          }));
        expect(await scrollState()).toEqual({ overflow: 'hidden', top: 0, pageTop: 0 });

        const email = page.locator('[data-contact-link="email"]');
        await email.click();
        const box = page.locator('[data-contact-email-box]');
        await expect(box).toBeVisible();
        await tallEmailBox(page, 0.7);
        const open = await scrollState();
        expect(open.overflow, 'o card rola').toBe('auto');
        expect(open.top, 'rolou até a caixinha').toBeGreaterThan(0);
        const rect = await box.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
        expect(rect.top).toBeGreaterThanOrEqual(-0.5);
        expect(rect.left).toBeGreaterThanOrEqual(-0.5);
        expect(rect.bottom).toBeLessThanOrEqual(viewport.height + 0.5);
        expect(rect.right).toBeLessThanOrEqual(viewport.width + 0.5);
        const address = box.locator('[data-contact-email-address]');
        expect(await address.evaluate((el) => getComputedStyle(el).userSelect)).not.toBe('none');
        expect(
          await address.evaluate((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            const selection = window.getSelection() as Selection;
            selection.removeAllRanges();
            selection.addRange(range);
            return selection.toString();
          })
        ).toBe('gabi@example.com');

        await page.keyboard.press('Escape');
        await expect(box).toBeHidden();
        await nextFrames(page);
        expect(await scrollState(), 'fechar tira a rolagem').toEqual({
          overflow: 'hidden',
          top: 0,
          pageTop: 0,
        });
      });
    }
  }
});

/**
 * #745 com a #713 — rótulos largos (12 "W", 7 links) descem a diagonal e diminuem a escala da lista;
 * a caixinha do e-mail aberta continua inteira na tela, com a subida da lista ou a rolagem do card.
 */
test.describe('/contato com 7 rótulos largos: a caixinha do e-mail inteira (#713, #745)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
    ]) {
      test(`${path} em ${viewport.width} × ${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await gotoContato(page, path, CONTACT_LINKS_MAX, WIDE_LABELS[0], [], true);
        await expect(page.locator('.contato-card__label')).toHaveText(
          Array(CONTACT_LINKS_MAX).fill(WIDE_LABELS[0])
        );
        await page.locator('[data-contact-link="email"]').click();
        const box = page.locator('[data-contact-email-box]');
        await expect(box).toBeVisible();
        await nextFrames(page);
        const rect = await box.evaluate((el) => el.getBoundingClientRect().toJSON() as DOMRect);
        expect(rect.top, 'topo').toBeGreaterThanOrEqual(-0.5);
        expect(rect.left, 'esquerda').toBeGreaterThanOrEqual(-0.5);
        expect(rect.bottom, 'fundo').toBeLessThanOrEqual(viewport.height + 0.5);
        expect(rect.right, 'direita').toBeLessThanOrEqual(viewport.width + 0.5);
        // Os rótulos largos continuam inteiros com a caixinha aberta.
        for (const letter of await labelLetters(page)) {
          expect(letter.whole, `${letter.text} inteiro`).toBe(true);
        }
      });
    }
  }
});

/**
 * #776 — no celular, com um número par de links, o "Email" fica à direita da lista: a caixinha
 * inclinada, que começa no texto dele, passaria da borda direita da lista. O script a empurra para a
 * esquerda o que sobra, e ela continua girada como o link e dentro da tela.
 */
test.describe('/contato no celular com o Email à direita: a caixinha não passa da lista (#776)', () => {
  for (const count of [4, 6]) {
    test(`${count} links em 375 × 812`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await gotoContato(page, '/contato', count);
      await page.locator('[data-contact-link="email"]').click();
      const box = page.locator('[data-contact-email-box]');
      await expect(box).toBeVisible();
      await nextFrames(page);
      const m = await box.evaluate((node) => {
        const el = node as HTMLElement;
        const item = el.closest('.contato-card__item') as HTMLElement;
        const list = el.closest('.contato-card__links') as HTMLElement;
        const t = new DOMMatrix(getComputedStyle(el).transform);
        return {
          even: [...(list.children as HTMLCollection)].indexOf(item) % 2 === 1,
          // A caixa girada e a lista, medidas na tela.
          box: el.getBoundingClientRect().toJSON() as DOMRect,
          list: list.getBoundingClientRect().toJSON() as DOMRect,
          push: Number.parseFloat(el.style.getPropertyValue('--email-box-push') || '0'),
          angle: (Math.atan2(t.b, t.a) * 180) / Math.PI,
          rect: el.getBoundingClientRect().toJSON() as DOMRect,
        };
      });
      expect(m.even, 'o Email é o último e fica à direita').toBe(true);
      expect(m.push, 'a caixinha foi empurrada').toBeGreaterThan(0);
      expect(m.box.right, 'não passa da lista à direita').toBeLessThanOrEqual(m.list.right + 1);
      expect(m.box.left, 'não passa da lista à esquerda').toBeGreaterThanOrEqual(m.list.left - 1);
      expect(m.angle).toBeCloseTo(-7.5, 1);
      expect(m.rect.left).toBeGreaterThanOrEqual(0);
      expect(m.rect.right).toBeLessThanOrEqual(375);
    });
  }
});

/** Um endereço longo que o schema aceita (39 caracteres). */
const LONG_EMAIL = 'gabriela.portfolio.arte@s2studio.com.br';

/**
 * #776 — um endereço longo num celular estreito (320 × 568): a caixinha não cabe numa linha na
 * largura da lista. Empurrada até a borda esquerda da lista e, se nem assim couber, com o endereço
 * quebrando (só nesse caso). Com o aviso mais longo ("Endereço selecionado.") visível, nada é
 * cortado: a caixa girada inteira fica dentro da lista e da tela, o endereço, o botão e o aviso
 * dentro da caixa, e a página não rola para o lado. Com o Email à esquerda (5 links) e à direita (4).
 */
test.describe('/contato com um e-mail longo num celular estreito (#776)', () => {
  for (const count of [4, 5]) {
    test(`${count} links em 320 × 568`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await setContactLinks(count, undefined, [], false, LONG_EMAIL);
      await page.goto('/contato');
      await settlePage(page);
      await page.locator('[data-contact-link="email"]').click();
      const box = page.locator('[data-contact-email-box]');
      await expect(box).toBeVisible();
      await expect(box.locator('[data-contact-email-address]')).toHaveText(LONG_EMAIL);
      await box.evaluate((el) => {
        const copy = el.querySelector('[data-contact-email-copy]') as HTMLElement;
        const status = el.querySelector('[data-contact-email-status]') as HTMLElement;
        status.textContent = copy.dataset.selected ?? '';
      });
      await expect(box.getByRole('status')).toHaveText('Endereço selecionado.');
      await nextFrames(page);
      const m = await box.evaluate((node) => {
        const el = node as HTMLElement;
        const list = el.closest('.contato-card__links') as HTMLElement;
        const card = el.closest('.contato-card') as HTMLElement;
        const doc = document.scrollingElement as HTMLElement;
        // Cada parte inteira dentro da área de conteúdo da caixa (sem o giro: `offset*`).
        const inside = (part: HTMLElement) =>
          part.offsetLeft >= 0 &&
          part.offsetTop >= 0 &&
          part.offsetLeft + part.offsetWidth <= el.clientWidth + 0.5 &&
          part.offsetTop + part.offsetHeight <= el.clientHeight + 0.5;
        const address = el.querySelector('[data-contact-email-address]') as HTMLElement;
        window.scrollBy(200, 0);
        card.scrollBy(200, 0);
        return {
          box: el.getBoundingClientRect().toJSON() as DOMRect,
          list: list.getBoundingClientRect().toJSON() as DOMRect,
          parts: ['address', 'copy', 'status'].map((name) =>
            inside(el.querySelector(`[data-contact-email-${name}]`) as HTMLElement)
          ),
          addressWhole: address.scrollWidth <= address.clientWidth + 0.5,
          docOverflow: doc.scrollWidth - doc.clientWidth,
          scrollX: window.scrollX,
          cardScrollLeft: card.scrollLeft,
        };
      });
      expect(m.box.left, 'dentro da lista à esquerda').toBeGreaterThanOrEqual(m.list.left - 1);
      expect(m.box.right, 'dentro da lista à direita').toBeLessThanOrEqual(m.list.right + 1);
      expect(m.box.left, 'dentro da tela').toBeGreaterThanOrEqual(0);
      expect(m.box.right, 'dentro da tela').toBeLessThanOrEqual(320);
      expect(m.box.top, 'dentro da tela').toBeGreaterThanOrEqual(0);
      expect(m.box.bottom, 'dentro da tela').toBeLessThanOrEqual(568);
      expect(m.parts, 'endereço, botão e aviso dentro da caixa').toEqual([true, true, true]);
      expect(m.addressWhole, 'o endereço não é cortado').toBe(true);
      expect(
        { docOverflow: m.docOverflow, scrollX: m.scrollX, cardScrollLeft: m.cardScrollLeft },
        'sem rolagem lateral'
      ).toEqual({ docOverflow: 0, scrollX: 0, cardScrollLeft: 0 });
    });
  }
});
