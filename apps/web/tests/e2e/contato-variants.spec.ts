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
  labels = false
): Promise<void> {
  const params = new URLSearchParams();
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
    expectNear(first.star.center[0], 1464, 15, 'x da 1ª estrela');
    expectNear(first.star.center[1], 424, 15, 'y da 1ª estrela');
    expectNear(last.angle, -7.5, 0.5, 'giro do último rótulo');
    expectNear(last.star.angle, -7.5, 0.5, 'giro da última estrela');
    expectNear(last.star.center[0], 1250, 15, 'x da última estrela');
    expectNear(last.star.center[1], 676, 15, 'y da última estrela');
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
    expectNear(first[0], 1464, 15, 'x da 1ª estrela');
    expectNear(first[1], 424, 15, 'y da 1ª estrela');
    expectNear(last[0], 1250, 15, 'x da última estrela');
    expectNear(last[1], 676, 15, 'y da última estrela');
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
            { name: 'título', quad: title.quad },
            ...links.map((link, i) => ({ name: `link ${i + 1}`, quad: link.quad })),
          ];
          expectApart(shapes);
          for (const shape of shapes.slice(1)) {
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
      await expect(page.locator('[data-contact-link="email"]')).toHaveAttribute(
        'href',
        'mailto:gabi@example.com'
      );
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
 * #714 — o limite do rótulo subiu para `CONTACT_SITE_LABEL_MAX` (12), para caber "@s2gabriela", e o
 * de contatos baixou para `CONTACT_LINKS_MAX` (7). Com o máximo de contatos e rótulos no limite,
 * de texto real, em todas as posições: nenhum rótulo cortado, nada encosta, tudo dentro da tela e a
 * letra no piso de 70 % ou acima, nas telas da #712. Registra a letra de cada posição.
 */
// Rótulos reais. Um rótulo só de letras largas (W, M) pode sair cortado ou encostar: ver o
// comentário de `CONTACT_SITE_LABEL_MAX` (#745).
const LABELS_AT_NEW_LIMIT = ['@s2gabriela', '@s2studio', 'Portfólio de', 'MAMÃE ESTUDI'];
const CLIP_VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1512, height: 982 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
];

test.describe('/contato com o máximo de contatos e rótulos de 12 caracteres (#714)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of CLIP_VIEWPORTS) {
      for (const label of LABELS_AT_NEW_LIMIT) {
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
            { name: 'título', quad: title.quad },
            ...links.map((link, i) => ({ name: `link ${i + 1}`, quad: link.quad })),
          ];
          expectApart(shapes);
          for (const shape of shapes.slice(1)) {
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
