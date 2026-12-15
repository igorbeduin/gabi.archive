import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPARKLES,
  paintSparkle,
  parseSiteConfig,
  parseSparkles,
  resolveSparkles,
  SILVER_SPARKLE_COLORS,
  SPARKLE_GLINT_COLOR,
  SPARKLES_LIMITS,
  type Sparkles,
  sparkleColor,
  sparkleRadius,
  sparklesError,
  sparklesFromAttribute,
  sparklesIssue,
} from '../src/index';

/**
 * #770 — brilhinhos configuráveis no `site.json` (campo `sparkles`). O padrão é o rosa misturado
 * escolhido no protótipo (a cor do About; a cada 4 estrelas, a 4ª 2,5× maior; pequenas de 3 a 6 px
 * e grandes de 7,5 a 15 px). A regra recusa o que sai dos limites, e a leitura do `site.json` troca
 * um valor inválido pelo padrão sem derrubar o documento (#475).
 */

const DB = join(import.meta.dirname, '..', 'db');
const fixture = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(DB, 'site.json'), 'utf8'));

const valid = (over: Partial<Sparkles> = {}): Sparkles => ({ ...DEFAULT_SPARKLES, ...over });

describe('padrão dos brilhinhos (#770)', () => {
  it('é o rosa misturado: cor do About, raio base 3, 1 grande a cada 4, 2,5×', () => {
    expect(DEFAULT_SPARKLES).toEqual({
      gradient: false,
      radius: 3,
      mix: true,
      mixEvery: 4,
      mixScale: 2.5,
    });
    expect(DEFAULT_SPARKLES).not.toHaveProperty('colors');
    expect(sparklesError(DEFAULT_SPARKLES)).toBeNull();
  });

  it('pequenas de 3 a 6 px e, a cada 4 estrelas, a 4ª de 7,5 a 15 px', () => {
    const radii = (random: number) =>
      [1, 2, 3, 4, 5, 6, 7, 8].map((i) => sparkleRadius(DEFAULT_SPARKLES, i, () => random));
    expect(radii(0)).toEqual([3, 3, 3, 7.5, 3, 3, 3, 7.5]);
    // O sorteio vai de 0 a quase 1: o limite de cima é o dobro do base.
    expect(radii(0.999_999).map((r) => Math.round(r * 1000) / 1000)).toEqual([
      6, 6, 6, 15, 6, 6, 6, 15,
    ]);
  });

  it('sem mistura, todas pequenas; a frequência e o fator mudam as grandes', () => {
    const off = valid({ mix: false });
    expect([1, 2, 3, 4].map((i) => sparkleRadius(off, i, () => 0))).toEqual([3, 3, 3, 3]);
    const every3 = valid({ radius: 2, mixEvery: 3, mixScale: 4 });
    expect([1, 2, 3, 4, 5, 6].map((i) => sparkleRadius(every3, i, () => 0))).toEqual([
      2, 2, 8, 2, 2, 8,
    ]);
  });

  it('a cor: sem lista, a do About (fallback); com lista, uma sorteada', () => {
    expect(sparkleColor(DEFAULT_SPARKLES, '#ffc6f7', () => 0.9)).toBe('#ffc6f7');
    const two = valid({ colors: ['#111111', '#222222'] });
    expect(sparkleColor(two, '#ffc6f7', () => 0)).toBe('#111111');
    expect(sparkleColor(two, '#ffc6f7', () => 0.99)).toBe('#222222');
  });
});

describe('limites da regra (#770)', () => {
  it('aceita os limites inclusive e de 1 a 6 cores', () => {
    const L = SPARKLES_LIMITS;
    for (const sparkles of [
      valid({ radius: L.radiusMin, mixEvery: L.mixEveryMin, mixScale: L.mixScaleMin }),
      valid({ radius: L.radiusMax, mixEvery: L.mixEveryMax, mixScale: L.mixScaleMax }),
      valid({ colors: ['#ffc6f7'] }),
      valid({ colors: Array(6).fill('#ABCDEF') }),
      valid({ colors: [...SILVER_SPARKLE_COLORS], gradient: true }),
    ]) {
      expect(sparklesError(sparkles), JSON.stringify(sparkles)).toBeNull();
    }
  });

  it('o tamanho das pequenas vai de 1 px (#848): 1 vale, abaixo de 1 é recusado', () => {
    expect(SPARKLES_LIMITS.radiusMin).toBe(1);
    expect(sparklesError(valid({ radius: 1 }))).toBeNull();
    for (const radius of [0.5, 0.99, 0]) {
      expect(sparklesError(valid({ radius }))).toBe(
        'Brilhinhos: o tamanho das pequenas precisa ficar entre 1 e 10 px.'
      );
    }
    // O site lê do `data-sparkles` e desenha com raio base 1: cada pequena entre 1 e 2 px.
    const tiny = sparklesFromAttribute(JSON.stringify(valid({ radius: 1, mix: false })));
    expect(tiny.radius).toBe(1);
    expect(sparkleRadius(tiny, 1, () => 0)).toBe(1);
    expect(sparkleRadius(tiny, 2, () => 0.999_999)).toBeLessThan(2);
  });

  it('com a mistura desligada, a frequência e o fator não bloqueiam e voltam ao padrão', () => {
    for (const off of [
      valid({ mix: false, mixEvery: 1, mixScale: 9 }),
      { ...valid({ mix: false }), mixEvery: Number.NaN, mixScale: null },
    ]) {
      expect(sparklesError(off), JSON.stringify(off)).toBeNull();
      expect(parseSparkles(off)).toMatchObject({ mix: false, mixEvery: 4, mixScale: 2.5 });
    }
    // Um valor válido desligado fica como está (ligar a mistura de novo o recupera).
    expect(parseSparkles(valid({ mix: false, mixEvery: 3, mixScale: 2 }))).toMatchObject({
      mixEvery: 3,
      mixScale: 2,
    });
    // Ligada, a mesma configuração é recusada.
    expect(sparklesError(valid({ mix: true, mixEvery: 1 }))).toMatch(/Uma grande a cada/);
  });

  it('recusa o que sai dos limites, com a mensagem do campo', () => {
    const cases: [unknown, RegExp][] = [
      [valid({ radius: 0.99 }), /tamanho/],
      [valid({ radius: 10.5 }), /tamanho/],
      [valid({ radius: Number.NaN }), /tamanho/],
      [valid({ mixEvery: 1 }), /Uma grande a cada/],
      [valid({ mixEvery: 11 }), /Uma grande a cada/],
      [valid({ mixEvery: 4.5 }), /Uma grande a cada/],
      [valid({ mixScale: 1.4 }), /Quantas vezes maior/],
      [valid({ mixScale: 4.01 }), /Quantas vezes maior/],
      [{ ...valid(), mix: 'sim' }, /inválida/],
      [{ ...valid(), gradient: 1 }, /inválida/],
      [{ ...valid(), radius: '3' }, /tamanho/],
      [valid({ colors: [] }), /de 1 a 6 cores/],
      [valid({ colors: Array(7).fill('#ffffff') }), /de 1 a 6 cores/],
      [null, /inválida/],
      ['rosa', /inválida/],
      [[DEFAULT_SPARKLES], /inválida/],
    ];
    for (const [value, message] of cases) {
      expect(sparklesError(value), JSON.stringify(value)).toMatch(message);
      expect(parseSparkles(value)).toBeNull();
    }
  });

  it('recusa hex inválido, inclusive injeção de CSS, e diz qual cor', () => {
    for (const bad of [
      'pink',
      '#fff',
      'ffc6f7',
      '#ffc6f7ff',
      '#ggc6f7',
      'rgb(255, 198, 247)',
      '#ffc6f7;background:url(x)',
      '',
      7,
    ]) {
      expect(sparklesError(valid({ colors: ['#ffffff', bad as string] })), String(bad)).toBe(
        'Brilhinhos: a cor 2 precisa ser um hex de 6 algarismos, como #1a2b3c.'
      );
    }
  });

  it('o problema diz de que campo vem, com a mesma mensagem (#850)', () => {
    const cases: [unknown, string][] = [
      [valid({ radius: 0.5 }), 'radius'],
      [valid({ mixEvery: 1 }), 'mixEvery'],
      [valid({ mixScale: 9 }), 'mixScale'],
      [valid({ colors: ['#e8d1e6', '#9b5'] }), 'colors'],
      [valid({ colors: [] }), 'colors'],
      [{ ...valid(), mix: 'sim' }, 'config'],
      // Cor e tamanho errados: vale o primeiro problema, o das cores (a ordem da mensagem).
      [valid({ colors: ['x'], radius: 0.5 }), 'colors'],
    ];
    for (const [value, field] of cases) {
      expect(sparklesIssue(value), JSON.stringify(value)).toEqual({
        field,
        message: sparklesError(value),
      });
    }
    // A reprodução da #850 (cor 1, uma cor a mais e o gradiente) é válida.
    const twoColors = valid({ colors: ['#e8d1e6', '#9b59b6'], gradient: true, radius: 1 });
    expect(sparklesIssue(twoColors)).toBeNull();
    expect(sparklesError(twoColors)).toBeNull();
  });

  it('o parse guarda só os campos conhecidos e os hex em minúsculas', () => {
    expect(parseSparkles({ ...valid({ colors: ['#ABCDEF'] }), extra: '<script>' })).toEqual(
      valid({ colors: ['#abcdef'] })
    );
  });
});

describe('leitura que nunca quebra (#770)', () => {
  it('resolveSparkles e o atributo caem no padrão com valor ausente, inválido ou JSON quebrado', () => {
    expect(resolveSparkles(undefined)).toEqual(DEFAULT_SPARKLES);
    expect(resolveSparkles(valid({ radius: 99 }))).toEqual(DEFAULT_SPARKLES);
    expect(sparklesFromAttribute(undefined)).toEqual(DEFAULT_SPARKLES);
    expect(sparklesFromAttribute('{"radius":')).toEqual(DEFAULT_SPARKLES);
    expect(sparklesFromAttribute(JSON.stringify(valid({ mixScale: 9 })))).toEqual(DEFAULT_SPARKLES);
    const custom = valid({ colors: ['#4a7fd0'], radius: 5, mixEvery: 3 });
    expect(sparklesFromAttribute(JSON.stringify(custom))).toEqual(custom);
  });

  it('o site.json sem o campo continua válido; o inválido vira padrão sem derrubar o documento', () => {
    const site = fixture();
    expect(site).not.toHaveProperty('sparkles');
    expect(parseSiteConfig(site).sparkles).toBeUndefined();
    const bad = parseSiteConfig({ ...site, sparkles: valid({ radius: 50 }) });
    expect(bad.sparkles).toBeUndefined();
    expect(bad.site.name).toBeTruthy();
    expect(parseSiteConfig({ ...site, sparkles: 'rosa' }).sparkles).toBeUndefined();
    expect(parseSiteConfig({ ...site, sparkles: valid({ colors: ['#4A7FD0'] }) }).sparkles).toEqual(
      valid({ colors: ['#4a7fd0'] })
    );
  });
});

describe('pintura da estrela (#770)', () => {
  function recorder() {
    const calls: string[] = [];
    const stops: [number, string][] = [];
    const ctx = {
      fillStyle: '' as unknown,
      beginPath: () => calls.push('beginPath'),
      moveTo: () => undefined,
      lineTo: () => undefined,
      closePath: () => undefined,
      fill: () =>
        calls.push(`fill:${typeof ctx.fillStyle === 'string' ? ctx.fillStyle : 'gradient'}`),
      createLinearGradient: () => ({
        addColorStop: (offset: number, color: string) => stops.push([offset, color]),
      }),
    };
    return { ctx, calls, stops };
  }

  it('cor única: um preenchimento só, na cor', () => {
    const { ctx, calls } = recorder();
    paintSparkle(ctx, { x: 10, y: 10, radius: 4 }, { color: '#ffc6f7' });
    expect(calls).toEqual(['beginPath', 'fill:#ffc6f7']);
  });

  it('gradiente: as cores na ordem, de ponta a ponta, e o brilho branco no miolo', () => {
    const { ctx, calls, stops } = recorder();
    paintSparkle(ctx, { x: 10, y: 10, radius: 4 }, { gradient: SILVER_SPARKLE_COLORS });
    expect(stops).toEqual([
      [0, '#f7f9fb'],
      [0.5, '#b9c0c9'],
      [1, '#6e7681'],
    ]);
    expect(calls).toEqual([
      'beginPath',
      'fill:gradient',
      'beginPath',
      `fill:${SPARKLE_GLINT_COLOR}`,
    ]);
  });
});
