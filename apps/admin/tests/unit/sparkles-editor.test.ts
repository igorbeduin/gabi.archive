// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_SPARKLES,
  parseSiteConfig,
  SILVER_SPARKLE_COLORS,
  type SiteConfig,
} from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import {
  configToSave,
  siteChangeCount,
  siteChangeKeys,
  siteSaveBlocker,
} from '../../src/lib/site-board';
import {
  applySparklesAction,
  applySparklesInput,
  previewSparkles,
  sparklesBlocker,
  sparklesControlsMarkup,
  sparklesSummary,
} from '../../src/lib/sparkles-editor';
import {
  PREVIEW_SAMPLE_COUNT,
  sampleStarCenter,
  sampleStarColor,
} from '../../src/lib/sparkles-preview';

/**
 * #770 — seção "Brilhinhos" do `/admin/site`: sem mudança, o `site.json` fica sem o campo (o site
 * usa o rosa misturado); a primeira mudança cria a configuração a partir do padrão; o save é
 * recusado fora da regra (a mesma da Function).
 */

const ABOUT = '#ffc6f7';
const fixture = (): SiteConfig =>
  parseSiteConfig(
    JSON.parse(
      readFileSync(join(import.meta.dirname, '../../../../packages/catalog/db/site.json'), 'utf8')
    )
  );

function input(attrs: Record<string, string>, value = '', checked = false): HTMLInputElement {
  const el = document.createElement('input');
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val);
  }
  el.value = value;
  el.checked = checked;
  return el;
}

function button(attrs: Record<string, string>): HTMLElement {
  const el = document.createElement('button');
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, val);
  }
  return el;
}

describe('seção Brilhinhos (#770)', () => {
  it('sem mudança, o save não grava o campo e nada conta como alteração', () => {
    const config = fixture();
    expect(config.sparkles).toBeUndefined();
    expect(configToSave(config, '2026-12-08')).not.toHaveProperty('sparkles');
    expect(sparklesBlocker(config)).toBeNull();
    expect(previewSparkles(config)).toEqual(DEFAULT_SPARKLES);
    const markup = sparklesControlsMarkup(config, ABOUT);
    expect(markup).toContain('aria-pressed="true">Rosa do About');
    expect(markup).toContain('data-action="sparkles-default" disabled');
  });

  it('a primeira cor editada cria a configuração a partir do padrão e conta uma alteração', () => {
    const config = fixture();
    const saved = siteChangeKeys(config);
    expect(
      applySparklesInput(config, input({ 'data-sparkles-color': '0' }, '#4A7FD0'), ABOUT)
    ).toBe('live');
    expect(config.sparkles).toEqual({ ...DEFAULT_SPARKLES, colors: ['#4a7fd0'] });
    expect(siteChangeCount(saved, config)).toBe(1);
    expect(configToSave(config, '2026-12-08').sparkles).toEqual({
      ...DEFAULT_SPARKLES,
      colors: ['#4a7fd0'],
    });
  });

  it('campos de tamanho e mistura: número e interruptor', () => {
    const config = fixture();
    applySparklesInput(config, input({ 'data-sparkles-field': 'radius' }, '5'), ABOUT);
    applySparklesInput(config, input({ 'data-sparkles-field': 'mixEvery' }, '3'), ABOUT);
    applySparklesInput(config, input({ 'data-sparkles-field': 'mixScale' }, '4'), ABOUT);
    expect(
      applySparklesInput(config, input({ type: 'checkbox', 'data-sparkles-field': 'mix' }), ABOUT)
    ).toBe('structure');
    expect(config.sparkles).toMatchObject({ radius: 5, mixEvery: 3, mixScale: 4, mix: false });
    expect(sparklesSummary(config.sparkles ?? DEFAULT_SPARKLES)).toBe(
      'Pequenas de 5 a 10 px, todas do mesmo jeito.'
    );
    expect(sparklesSummary(DEFAULT_SPARKLES)).toBe(
      'Pequenas de 3 a 6 px; a cada 4 estrelas, a 4ª sai 2,5× maior (7,5 a 15 px).'
    );
  });

  it('o save é recusado fora da regra, com a mensagem; a prévia guarda a última válida', () => {
    const config = fixture();
    applySparklesInput(config, input({ 'data-sparkles-field': 'radius' }, '12'), ABOUT);
    const message = 'Brilhinhos: o tamanho das pequenas precisa ficar entre 1 e 10 px.';
    expect(sparklesBlocker(config)).toBe(message);
    expect(siteSaveBlocker(config)).toBe(message);
    expect(previewSparkles(config)).toBeNull();
    // O aviso vai ao lado do campo do tamanho (#850), não ao lado das cores nem no resumo.
    const box = document.createElement('div');
    box.innerHTML = sparklesControlsMarkup(config, ABOUT);
    const errors = (field: string) =>
      box.querySelector(`[data-sparkles-error="${field}"]`)?.textContent;
    expect(errors('radius')).toBe(message);
    expect(errors('colors')).toBe('');
    expect(box.querySelector('[data-sparkles-summary]')?.textContent).toBe('');
    const radius = box.querySelector('[data-sparkles-field="radius"]');
    expect(radius?.getAttribute('aria-invalid')).toBe('true');
    expect(radius?.getAttribute('aria-describedby')).toBe('sparkles-error-radius');
    expect(box.querySelector('#sparkles-error-radius')?.closest('.sparkles__field')).toBe(
      radius?.closest('.sparkles__field')
    );

    applySparklesInput(config, input({ 'data-sparkles-field': 'radius' }, '4'), ABOUT);
    applySparklesInput(config, input({ 'data-sparkles-color': '0' }, '#abc'), ABOUT);
    expect(siteSaveBlocker(config)).toBe(
      'Brilhinhos: a cor 1 precisa ser um hex de 6 algarismos, como #1a2b3c.'
    );
    // Cor errada: o aviso fica nas cores, e o resumo dos tamanhos continua.
    box.innerHTML = sparklesControlsMarkup(config, ABOUT);
    expect(errors('colors')).toBe(
      'Brilhinhos: a cor 1 precisa ser um hex de 6 algarismos, como #1a2b3c.'
    );
    expect(errors('radius')).toBe('');
    expect(box.querySelector('[data-sparkles-field="radius"]')?.hasAttribute('aria-invalid')).toBe(
      false
    );
    expect(box.querySelector('[data-sparkles-summary]')?.textContent).toMatch(/^Pequenas de 4/);
    // O seletor de cada cor também aponta para o aviso das cores.
    expect(
      box
        .querySelector('input[type="color"][data-sparkles-color="0"]')
        ?.getAttribute('aria-describedby')
    ).toBe('sparkles-error-colors');
    // Sem campo próprio (interruptor fora de booleano), o aviso vai ao resumo.
    expect(sparklesSummary({ ...DEFAULT_SPARKLES, mix: 'sim' } as never)).toBe(
      'Brilhinhos: configuração inválida.'
    );
  });

  it('presets, adicionar e tirar cor (até 6) e "Usar o padrão"', () => {
    const config = fixture();
    expect(
      applySparklesAction(
        config,
        button({ 'data-action': 'sparkles-preset', 'data-preset': 'silver' }),
        ABOUT
      )
    ).toBe(true);
    expect(config.sparkles).toMatchObject({ colors: [...SILVER_SPARKLE_COLORS], gradient: true });
    expect(sparklesControlsMarkup(config, ABOUT)).toContain('aria-pressed="true">Prata');

    const add = button({ 'data-action': 'sparkles-add-color' });
    for (let i = 0; i < 5; i++) {
      applySparklesAction(config, add, ABOUT);
    }
    expect(config.sparkles?.colors).toHaveLength(6);
    expect(sparklesControlsMarkup(config, ABOUT)).toContain(
      'data-action="sparkles-add-color" disabled'
    );
    applySparklesAction(
      config,
      button({ 'data-action': 'sparkles-remove-color', 'data-index': '0' }),
      ABOUT
    );
    expect(config.sparkles?.colors).toHaveLength(5);
    expect(config.sparkles?.colors?.[0]).toBe('#b9c0c9');

    applySparklesAction(
      config,
      button({ 'data-action': 'sparkles-preset', 'data-preset': 'about' }),
      ABOUT
    );
    expect(config.sparkles).not.toHaveProperty('colors');
    expect(config.sparkles?.gradient).toBe(false);

    applySparklesAction(config, button({ 'data-action': 'sparkles-default' }), ABOUT);
    expect(config.sparkles).toBeUndefined();
    expect(applySparklesAction(config, button({ 'data-action': 'outra' }), ABOUT)).toBe(false);
  });

  it('o "há alterações" ignora a ordem das chaves e o padrão explícito', () => {
    const silver = button({ 'data-action': 'sparkles-preset', 'data-preset': 'silver' });
    const pink = button({ 'data-action': 'sparkles-preset', 'data-preset': 'about' });
    // Como o R2 devolve: a lista primeiro (`parseSparkles`).
    const config = fixture();
    config.sparkles = { colors: [...SILVER_SPARKLE_COLORS], ...DEFAULT_SPARKLES, gradient: true };
    expect(Object.keys(config.sparkles)[0]).toBe('colors');
    const saved = siteChangeKeys(config);
    // Prata → Rosa → Prata: a lista volta para o fim do objeto, mas não conta alteração.
    applySparklesAction(config, pink, ABOUT);
    expect(siteChangeCount(saved, config)).toBe(1);
    applySparklesAction(config, silver, ABOUT);
    expect(Object.keys(config.sparkles ?? {}).at(-1)).toBe('colors');
    expect(siteChangeCount(saved, config)).toBe(0);

    // Sem configuração, ligar e desligar a mistura cria o padrão explícito: não conta alteração.
    const fresh = fixture();
    const before = siteChangeKeys(fresh);
    applySparklesInput(
      fresh,
      input({ type: 'checkbox', 'data-sparkles-field': 'mix' }, '', false),
      ABOUT
    );
    expect(siteChangeCount(before, fresh)).toBe(1);
    applySparklesInput(
      fresh,
      input({ type: 'checkbox', 'data-sparkles-field': 'mix' }, '', true),
      ABOUT
    );
    expect(fresh.sparkles).toBeDefined();
    expect(siteChangeCount(before, fresh)).toBe(0);
  });

  it('a amostra da prévia: as cores em sequência e a fileira de estrelas no quadro', () => {
    expect(PREVIEW_SAMPLE_COUNT).toBe(8);
    expect(sampleStarColor(DEFAULT_SPARKLES, ABOUT, 3)).toBe(ABOUT);
    const two = { ...DEFAULT_SPARKLES, colors: ['#111111', '#222222'] };
    expect([1, 2, 3, 4].map((i) => sampleStarColor(two, ABOUT, i))).toEqual([
      '#111111',
      '#222222',
      '#111111',
      '#222222',
    ]);
    expect(sampleStarCenter(1, 400, 300)).toEqual({ x: 25, y: 216 });
  });
});
