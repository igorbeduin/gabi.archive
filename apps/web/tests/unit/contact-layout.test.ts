import { CONTACT_LINKS_MAX, CONTACT_SITE_LABEL_MAX } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  bandHeight,
  closestDistances,
  contactLinksLayout,
  FALLING_ROTATION,
  FALLING_STAR_ROTATION,
  FIRST_LINK_ANCHOR,
  LABEL_FONT_SIZE,
  LABEL_MAX,
  LABEL_WIDE_MAX,
  LAST_LINK_ANCHOR,
  LINKS_SPREAD,
  LINKS_START,
  labelFit,
  labelLength,
  labelWidth,
  MAX_GUARANTEED_LINKS,
  MIN_LABEL_FIT,
  MIN_LINKS_SCALE,
  narrowLinkOffsets,
  RISING_ROTATION,
} from '../../src/lib/contact-layout';
import { ui } from '../../src/lib/i18n';

/**
 * #627 — a "diagonal alternada" da `/contato` (regra aprovada pelo dono em 22/11/2026): só a
 * quantidade de links decide onde cada um fica e quanto gira, no quadro de 1920 × 1080 da página 16.
 */

const dx = LAST_LINK_ANCHOR.x - FIRST_LINK_ANCHOR.x;
const dy = LAST_LINK_ANCHOR.y - FIRST_LINK_ANCHOR.y;

/**
 * O ponto está na diagonal: a direção das duas âncoras do PDF, a partir de onde ela começa
 * (`LINKS_START`, a âncora do "Instagram" um pouco acima, #715), com folga de arredondamento.
 */
function onDiagonal({ x, y }: { x: number; y: number }): boolean {
  const expectedX = LINKS_START.x + ((y - LINKS_START.y) * dx) / dy;
  return Math.abs(x - expectedX) < 0.2;
}

/** A âncora do "Email" espalhada (#715): na diagonal, `LINKS_SPREAD` vezes a distância do PDF. */
const SPREAD_LAST = {
  x: LINKS_START.x + dx * LINKS_SPREAD,
  y: LINKS_START.y + dy * LINKS_SPREAD,
};

describe('contactLinksLayout', () => {
  it('sem links, sem posições (a lista nem aparece)', () => {
    expect(contactLinksLayout(0)).toEqual({ scale: 1, links: [] });
  });

  it('um link só é o último: na âncora do "Email", subindo', () => {
    expect(contactLinksLayout(1)).toMatchObject({
      scale: 1,
      links: [{ ...LAST_LINK_ANCHOR, rotate: RISING_ROTATION, starRotate: RISING_ROTATION }],
    });
  });

  it('com 2 links reproduz a página 16, um pouco mais espalhada (#715): "Instagram" e "Email"', () => {
    const { scale, links } = contactLinksLayout(2);
    expect(scale).toBe(1);
    expect(links[0]).toMatchObject({ x: 1464, y: 392, rotate: 5.9, starRotate: 10.5 });
    expect(links[0].labelMax).toBe(LABEL_MAX);
    expect(links[1]).toMatchObject({ rotate: -7.5, starRotate: -7.5, labelMax: LABEL_MAX });
    expect(links[1].x).toBeCloseTo(SPREAD_LAST.x, 0);
    expect(links[1].y).toBeCloseTo(SPREAD_LAST.y, 0);
  });

  it('com 3 links (a produção): o 1º e o último nas âncoras espalhadas, o do meio na diagonal', () => {
    const { scale, links } = contactLinksLayout(3);
    expect(scale).toBe(1);
    expect(links.map((link) => link.rotate)).toEqual([
      FALLING_ROTATION,
      RISING_ROTATION,
      RISING_ROTATION,
    ]);
    expect(links[0]).toMatchObject(LINKS_START);
    // A tolerância da aceitação: ± 15 px do quadro.
    expect(Math.abs(links[2].x - SPREAD_LAST.x)).toBeLessThanOrEqual(15);
    expect(Math.abs(links[2].y - SPREAD_LAST.y)).toBeLessThanOrEqual(15);
    expect(onDiagonal(links[1])).toBe(true);
    expect(links[1].y).toBeGreaterThan(links[0].y);
    expect(links[1].y).toBeLessThan(links[2].y);
  });

  for (const count of [5, 8]) {
    it(`com ${count} links: giros alternados, o último −7,5°, todos na diagonal, descendo`, () => {
      const { links } = contactLinksLayout(count);
      expect(links).toHaveLength(count);
      links.forEach((link, i) => {
        const rotate = i === count - 1 || i % 2 === 1 ? RISING_ROTATION : FALLING_ROTATION;
        expect(link.rotate, `giro do link ${i + 1}`).toBe(rotate);
        expect(link.starRotate, `giro da estrela ${i + 1}`).toBe(
          rotate === FALLING_ROTATION ? FALLING_STAR_ROTATION : RISING_ROTATION
        );
        expect(onDiagonal(link), `link ${i + 1} na diagonal`).toBe(true);
        if (i > 0) {
          expect(link.y, `link ${i + 1} abaixo do anterior`).toBeGreaterThan(links[i - 1].y);
        }
      });
      expect(links[0]).toMatchObject(LINKS_START);
    });
  }

  it('a diagonal desce além da âncora do "Email" antes de a letra diminuir', () => {
    const five = contactLinksLayout(5);
    expect(five.scale).toBe(1);
    expect(five.links[4].y).toBeGreaterThan(LAST_LINK_ANCHOR.y);
  });

  it(`até ${MAX_GUARANTEED_LINKS} links nenhum par de vizinhos encosta (passo ≥ o mínimo)`, () => {
    for (let count = 2; count <= MAX_GUARANTEED_LINKS; count++) {
      const layout = contactLinksLayout(count);
      const minimum = bandHeight(layout.scale);
      closestDistances(layout).forEach((distance, i) => {
        // 0,3 px de folga: as posições saem arredondadas a 0,1 px.
        expect(distance, `${count} links, par ${i + 1}–${i + 2}`).toBeGreaterThanOrEqual(
          minimum - 0.3
        );
      });
    }
  });

  it('com 8 links só os rótulos que sobem logo abaixo de um que desce ficam mais curtos', () => {
    const { scale, links } = contactLinksLayout(8);
    expect(scale).toBe(MIN_LINKS_SCALE);
    links.forEach((link, i) => {
      const shortened = i % 2 === 1;
      expect(link.labelMax < LABEL_MAX, `link ${i + 1}`).toBe(shortened);
    });
  });

  it('a área de clique de cada link cabe na distância até os vizinhos', () => {
    for (let count = 2; count <= MAX_GUARANTEED_LINKS; count++) {
      const layout = contactLinksLayout(count);
      const distances = closestDistances(layout);
      layout.links.forEach((link, i) => {
        const room = Math.min(distances[i - 1] ?? Infinity, distances[i] ?? Infinity);
        expect(link.hit, `${count} links, link ${i + 1}`).toBeLessThanOrEqual(room);
        expect(link.hit).toBeGreaterThan(0);
      });
    }
  });

  it('com muitos links a letra diminui até o piso de 70 %, sem passar do fundo do quadro', () => {
    let previous = 1;
    for (const count of [6, 8, 10, 20]) {
      const { scale, links } = contactLinksLayout(count);
      expect(scale, `${count} links`).toBeLessThanOrEqual(previous);
      expect(scale).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
      expect(links[count - 1].y).toBeLessThanOrEqual(1080 - 24 - 34 * scale + 0.1);
      previous = scale;
    }
    expect(contactLinksLayout(8).scale).toBeLessThan(1);
    expect(contactLinksLayout(20).scale).toBe(MIN_LINKS_SCALE);
  });
});

describe('labelFit', () => {
  it('conta o acento composto (NFD) como um caractere só, como o admin (#630)', () => {
    const nfc = 'Portfólio';
    const nfd = 'Portfo\u0301lio';
    expect(nfd).not.toBe(nfc);
    expect(labelLength(nfd)).toBe(9);
    // A vaga mais curta com o máximo que a página garante (9 links, um `site.json` salvo antes da
    // #714): 9 caracteres cabem sem diminuir a letra, e o NFD conta como o NFC.
    const shortest = Math.min(
      ...contactLinksLayout(MAX_GUARANTEED_LINKS).links.map((l) => l.labelMax)
    );
    expect(shortest).toBeLessThan(LABEL_MAX);
    expect(labelFit(nfd, shortest)).toBe(1);
    expect(labelFit(nfd, shortest)).toBe(labelFit(nfc, shortest));
    expect(narrowLinkOffsets(['Instagram', nfd])).toEqual(narrowLinkOffsets(['Instagram', nfc]));
  });

  it('não mexe em rótulo que cabe ("Instagram do archive", o mais longo de hoje)', () => {
    expect(labelFit('Instagram do archive', LABEL_MAX)).toBe(1);
    expect(labelFit('Email', 97)).toBe(1);
  });

  it('diminui a letra de um rótulo longo do admin, com piso', () => {
    const fit = labelFit('Loja online da Gabi — S2 Studio', LABEL_MAX);
    expect(fit).toBeLessThan(1);
    expect(fit).toBeGreaterThan(0.6);
    expect(labelFit('x'.repeat(200), LABEL_MAX)).toBe(MIN_LABEL_FIT);
  });
});

describe('limites do admin (#630)', () => {
  it('o máximo de contatos do admin está dentro do que a regra garante', () => {
    expect(CONTACT_LINKS_MAX).toBeLessThanOrEqual(MAX_GUARANTEED_LINKS);
  });

  it('um site.json salvo antes da #714, com 9 links e rótulos de até 9 caracteres, fica sem redução', () => {
    const { scale, links } = contactLinksLayout(MAX_GUARANTEED_LINKS);
    expect(scale).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
    const shortest = Math.min(...links.map((link) => link.labelMax));
    expect(labelFit('x'.repeat(9), shortest)).toBe(1);
  });

  it('com o máximo de contatos, um rótulo no limite não tem a letra reduzida (#630, #714, #779)', () => {
    expect([CONTACT_LINKS_MAX, CONTACT_SITE_LABEL_MAX]).toEqual([7, 14]);
    const { scale, links } = contactLinksLayout(CONTACT_LINKS_MAX);
    // A letra do rótulo é `scale · labelFit`: com o fator 1, fica na escala da lista, acima do piso.
    expect(scale).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
    // Com 7 links a diagonal não encurta nenhuma vaga.
    expect(links.every((link) => link.labelMax === LABEL_MAX)).toBe(true);
    for (const label of [
      'x'.repeat(CONTACT_SITE_LABEL_MAX),
      '@s2gabriela',
      '@s2gabbriela',
      '@s2studio_____',
    ]) {
      for (const [i, link] of links.entries()) {
        expect(labelFit(label, link.labelMax), `link ${i + 1}: ${label}`).toBe(1);
      }
    }
  });

  it('com o máximo de contatos e qualquer Instagram, os rótulos fixos ficam no piso de 70 %', () => {
    const fixed = (['pt', 'en'] as const).flatMap((locale) => {
      const t = ui(locale).contactPage;
      return [t.archiveInstagram, t.studioInstagram];
    });
    const letters = (count: number) => {
      const { scale, links } = contactLinksLayout(count);
      return links.flatMap((link) => fixed.map((label) => scale * labelFit(label, link.labelMax)));
    };
    for (const letter of letters(CONTACT_LINKS_MAX)) {
      expect(letter).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
    }
    // Com um link a mais, algum rótulo fixo já fica abaixo do piso: o limite é o maior que cabe.
    expect(Math.min(...letters(CONTACT_LINKS_MAX + 1))).toBeLessThan(MIN_LINKS_SCALE);
  });
});

/**
 * #745 — a largura do rótulo vem dos glifos da Archivo Narrow, não de uma média por caractere: um
 * rótulo só de letras largas (W, M) afasta os links e não perde letra.
 */
describe('rótulos de letras largas (#745)', () => {
  const WIDE = ['W', 'M'].map((char) => char.repeat(CONTACT_SITE_LABEL_MAX));

  it('mede pelo glifo: W e M são mais largos que a média, "i" e "l" mais estreitos', () => {
    // Avanço do W (0,774 em) e do "l" (0,182 em) da fonte, menos o −7,5 % do PDF.
    expect(labelWidth('W')).toBeCloseTo(0.699, 3);
    expect(labelWidth('l')).toBeCloseTo(0.107, 3);
    expect(labelWidth('WWW')).toBeCloseTo(3 * labelWidth('W'), 6);
    // NFC: "é" composto conta como o glifo pronto.
    expect(labelWidth('e\u0301')).toBe(labelWidth('é'));
    for (const label of WIDE) {
      expect(labelWidth(label) * LABEL_FONT_SIZE).toBeGreaterThan(LABEL_MAX);
    }
    expect(LABEL_WIDE_MAX).toBe(Math.ceil(labelWidth(WIDE[0]) * LABEL_FONT_SIZE));
    // Os acentos soltos têm avanço 0: com o espaçamento negativo, a largura não fica abaixo de zero.
    expect(labelWidth('`¨´¸')).toBe(0);
    expect(labelWidth('')).toBe(0);
    // Emoji: 1,3 em cada (a fonte de emoji é mais larga que a letra); junções e seletores, 0.
    expect(labelWidth('🌸')).toBeCloseTo(1.3 - 0.075, 6);
    expect(labelWidth('👩‍🎨')).toBeGreaterThan(2 * 1.3 - 4 * 0.075 - 1e-6);
    // Emoji no limite passam da largura de outros tantos "W": diminuem a própria letra, não somem
    // com reticências.
    const emoji = '🌸'.repeat(CONTACT_SITE_LABEL_MAX);
    expect(labelWidth(emoji)).toBeGreaterThan(labelWidth(WIDE[0]));
    const fit = labelFit(emoji, LABEL_WIDE_MAX);
    expect(fit).toBeLessThan(1);
    expect(labelWidth(emoji) * LABEL_FONT_SIZE * fit).toBeLessThanOrEqual(LABEL_WIDE_MAX);
  });

  it('sem rótulo largo, a composição é a mesma de só a quantidade', () => {
    const real = ['@s2gabriela', 'Portfólio de', 'MAMÃE ESTUDI', 'Instagram do archive'];
    for (let count = 1; count <= MAX_GUARANTEED_LINKS; count++) {
      const labels = Array.from({ length: count }, (_, i) => real[i % real.length]);
      expect(contactLinksLayout(count, labels)).toEqual(contactLinksLayout(count));
    }
  });

  for (const label of WIDE) {
    it(`com ${CONTACT_LINKS_MAX} links "${label}": letra ≥ 70 %, sem redução e nada encosta`, () => {
      const layout = contactLinksLayout(CONTACT_LINKS_MAX, Array(CONTACT_LINKS_MAX).fill(label));
      expect(layout.scale).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
      for (const [i, link] of layout.links.entries()) {
        expect(labelFit(label, link.labelMax), `link ${i + 1}`).toBe(1);
        // A vaga cabe o rótulo medido (até a tolerância de 3 % do `labelFit`): com a média antiga,
        // a vaga era a de `LABEL_MAX` (370 px) e o rótulo, de ~480 px, saía cortado.
        expect(link.labelMax * 1.03, `vaga do link ${i + 1}`).toBeGreaterThanOrEqual(
          labelWidth(label) * LABEL_FONT_SIZE
        );
      }
      // 0,3 px de folga: as posições saem arredondadas a 0,1 px.
      for (const distance of closestDistances(layout)) {
        expect(distance).toBeGreaterThanOrEqual(bandHeight(layout.scale) - 0.3);
      }
    });
  }

  it('no celular, o rótulo largo desce o link de baixo mais que um de letras médias', () => {
    const wide = narrowLinkOffsets(Array(CONTACT_LINKS_MAX).fill(WIDE[0]));
    const plain = narrowLinkOffsets(
      Array(CONTACT_LINKS_MAX).fill('x'.repeat(CONTACT_SITE_LABEL_MAX))
    );
    expect(Math.max(...wide)).toBeGreaterThan(Math.max(...plain));
  });
});

/**
 * #779 — o limite subiu de 12 para 14 caracteres, para caber "@s2studio_____". Os 14 ficam escritos
 * aqui, e não pelo `CONTACT_SITE_LABEL_MAX`, para o teste falhar com o limite de antes: com 12, a
 * composição conta com a largura de 12 "W" (`LABEL_WIDE_MAX`), e 14 letras largas perdem letra.
 */
describe('rótulos de 14 caracteres (#779)', () => {
  const LABELS = ['@s2studio_____', 'W'.repeat(14), 'M'.repeat(14), '@s2gabbriela'];

  it('o limite de caracteres é 14', () => {
    expect(CONTACT_SITE_LABEL_MAX).toBe(14);
    expect(LABELS.map(labelLength)).toEqual([14, 14, 14, 12]);
    expect(LABEL_WIDE_MAX).toBe(Math.ceil(labelWidth('W'.repeat(14)) * LABEL_FONT_SIZE));
  });

  for (const label of LABELS) {
    it(`com ${CONTACT_LINKS_MAX} links "${label}": letra ≥ 70 %, sem redução e nada encosta`, () => {
      const layout = contactLinksLayout(CONTACT_LINKS_MAX, Array(CONTACT_LINKS_MAX).fill(label));
      expect(layout.scale).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
      for (const [i, link] of layout.links.entries()) {
        const fit = labelFit(label, link.labelMax);
        expect(fit, `link ${i + 1}`).toBe(1);
        expect(layout.scale * fit, `letra do link ${i + 1}`).toBeGreaterThanOrEqual(
          MIN_LINKS_SCALE
        );
        expect(link.labelMax * 1.03, `vaga do link ${i + 1}`).toBeGreaterThanOrEqual(
          labelWidth(label) * LABEL_FONT_SIZE
        );
      }
      for (const distance of closestDistances(layout)) {
        expect(distance).toBeGreaterThanOrEqual(bandHeight(layout.scale) - 0.3);
      }
    });
  }
});

/**
 * #779 (revisão) — o piso de 70 % com qualquer quantidade de links, de 1 a `CONTACT_LINKS_MAX`,
 * com o rótulo de 14 caracteres largos só no 1º link ou em todos. Hoje falha: o 1º link, o mais à
 * direita da diagonal, tem a vaga limitada pela borda direita do quadro (`toEdge`, 379 px na
 * escala 1), e 14 "W" ali caem para 64,0 % com 2 a 5 links (14 "%": 68,4 %). Com 12 "W" o pior
 * caso era 74,7 %. Os rótulos reais ficam acima ("WOMEN WHO MAKE": 81,0 %). Fica como `it.fails`
 * por decisão do dono (09/12/2026, #779): por ora valem só os links reais, e o caso volta a ser
 * pensado se entrarem links novos. Se o piso passar a valer, o `it.fails` acusa e vira `it`.
 */
describe('piso de 70 % com 1 a 7 links e 14 caracteres largos (#779)', () => {
  const LABELS = ['W', 'M', '%'].map((char) => char.repeat(14));

  const lowestLetter = (label: string) => {
    let lowest = Number.POSITIVE_INFINITY;
    for (let count = 1; count <= CONTACT_LINKS_MAX; count++) {
      for (const everywhere of [false, true]) {
        const labels = Array.from({ length: count }, (_, i) =>
          everywhere || i === 0 ? label : 'Email'
        );
        const { scale, links } = contactLinksLayout(count, labels);
        for (const [i, link] of links.entries()) {
          if (labels[i] === label) {
            lowest = Math.min(lowest, scale * labelFit(label, link.labelMax));
          }
        }
      }
    }
    return lowest;
  };

  it.fails('a letra de cada rótulo fica em 70 % ou acima, com qualquer quantidade de links', () => {
    for (const label of LABELS) {
      expect(lowestLetter(label), label).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
    }
  });

  it('a medida de hoje, para a decisão: 14 "W" e 14 "%" no 1º link com 2 a 5 links', () => {
    expect(lowestLetter('W'.repeat(14))).toBeCloseTo(0.64, 2);
    expect(lowestLetter('%'.repeat(14))).toBeCloseTo(0.684, 2);
    expect(lowestLetter('M'.repeat(14))).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
    expect(lowestLetter('W'.repeat(12))).toBeGreaterThanOrEqual(MIN_LINKS_SCALE);
  });
});

/**
 * #715 — a Gabi pediu o "Instagram" um pouquinho mais alto e os links um pouquinho mais separados.
 * A diagonal e os giros não mudam: ela começa `FIRST_LINK_RAISE` px do quadro acima da âncora do
 * PDF e os passos crescem `LINKS_SPREAD` quando há espaço; com a diagonal até o fundo, ganha a letra.
 * Medidas de antes (HEAD 3dc49df), em px do quadro: 1º link em y = 424; do 1º ao último, 256 com 3
 * links, 503 com 5 e escala 0,788 com 7.
 */
describe('links mais espalhados (#715)', () => {
  it('a diagonal começa 32 px acima da âncora do "Instagram", no mesmo x', () => {
    expect(LINKS_START).toEqual({ x: FIRST_LINK_ANCHOR.x, y: FIRST_LINK_ANCHOR.y - 32 });
    for (let count = 2; count <= MAX_GUARANTEED_LINKS; count++) {
      expect(contactLinksLayout(count).links[0], `${count} links`).toMatchObject({
        x: 1464,
        y: 392,
      });
    }
  });

  const span = (count: number) => {
    const { links } = contactLinksLayout(count);
    return (links.at(-1)?.y ?? 0) - links[0].y;
  };

  it('com 2 e 3 links, 15 % da distância das âncoras do PDF entre o 1º e o último', () => {
    expect(span(2)).toBeCloseTo(252 * 1.15, 0);
    expect(span(3)).toBeCloseTo(252 * 1.15, 0);
  });

  it('com 5 links (o fixture), os passos 15 % maiores que o mínimo de antes', () => {
    expect(contactLinksLayout(5).scale).toBe(1);
    expect(span(5)).toBeCloseTo(503 * 1.15, 0);
  });

  it('com 7 links, a subida do 1º dá letra maior que antes, ainda até o fundo do quadro', () => {
    expect(contactLinksLayout(CONTACT_LINKS_MAX).scale).toBeGreaterThan(0.788);
  });
});
