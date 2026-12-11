import { afterEach, describe, expect, it, vi } from 'vitest';
import { growthRatio, LINEAR_RATIO_MAX } from '../../../../scripts/test-support/linear-time.ts';
import type { DataPoint } from '../../src/lib/metrics';
import {
  handleRum,
  normalizeErrorFile,
  normalizeErrorMessage,
  parseBeacon,
  parseEvent,
  type RateLimiter,
  RUM_MAX_BYTES,
  RUM_MAX_EVENTS,
  rumConfig,
  rumPoint,
  rumSampleForPage,
  trailingTermStart,
} from '../../src/lib/rum';
import {
  addError,
  addLongTask,
  addMedia,
  drainQueue,
  emptyQueue,
  IDLE_QUIET_MS,
  IDLE_WINDOW_MS,
  mediaEntryKind,
  mediaKindOf,
  watchIdleHome,
} from '../../src/lib/rum-client';
import { rumSampleOf } from '../../src/lib/rum-sample';

// RUM do site (#161, ADR 015): esquema fechado, origem, tamanho, limite por IP e nada sensível.
const SITE = 'https://gabi.archive';
const vital = {
  t: 'vital',
  page: 'home',
  name: 'LCP',
  value: 1200,
  rating: 'good',
  nav: 'navigate',
};
const sink = () => {
  const points: DataPoint[] = [];
  return { points, dataset: { writeDataPoint: (p: DataPoint) => points.push(p) } };
};
const on = { enabled: true, sample: 0.1, allowNoLimit: true };
const post = (body: string, headers: Record<string, string> = {}) =>
  new Request(`${SITE}/api/rum`, {
    method: 'POST',
    headers: { origin: SITE, 'cf-connecting-ip': '203.0.113.7', ...headers },
    body,
  });
const beacon = (...events: unknown[]) => JSON.stringify({ v: 1, events });

describe('rumConfig', () => {
  it('só `true` liga; a amostragem vai de 0 a 1 e cai em 10% sem valor válido', () => {
    expect(rumConfig({})).toEqual({ enabled: false, sample: 0.1, allowNoLimit: false });
    expect(rumConfig({ RUM_ENABLED: '1' }).enabled).toBe(false);
    expect(rumConfig({ RUM_ENABLED: 'true', RUM_SAMPLE: '0.5' })).toMatchObject({
      enabled: true,
      sample: 0.5,
      allowNoLimit: false,
    });
    expect(rumConfig({ RUM_SAMPLE: '7' }).sample).toBe(1);
    expect(rumConfig({ RUM_SAMPLE: 'abc' }).sample).toBe(0.1);
    expect(rumSampleForPage({ RUM_ENABLED: 'false', RUM_SAMPLE: '1' })).toBeNull();
    expect(rumSampleForPage({ RUM_ENABLED: 'true', RUM_SAMPLE: '1' })).toBe(1);
  });
});

describe('esquema do beacon', () => {
  it('aceita cada tipo de evento do esquema', () => {
    const events = [
      vital,
      { t: 'media', page: 'showcase', kind: 'image', count: 2, maxMs: 300, totalMs: 500, bytes: 0 },
      { t: 'longtask', page: 'archive', count: 1, totalMs: 80, maxMs: 80 },
      {
        t: 'idle',
        page: 'home',
        windowMs: 5000,
        frames: -1,
        framesMs: 0,
        longtasks: 0,
        animations: 2,
      },
      { t: 'error', page: 'home', message: 'x is not defined', file: 'Layout.abc.js', count: 1 },
    ];
    expect(parseBeacon({ v: 1, events })?.events).toHaveLength(5);
  });

  it('derruba evento com chave a mais, tipo desconhecido ou valor fora do domínio', () => {
    expect(parseEvent({ ...vital, id: 'v5-123' })).toBeNull();
    expect(parseEvent({ ...vital, navigationURL: '/showcase/x' })).toBeNull();
    expect(parseEvent({ ...vital, page: '/showcase/segredo' })).toBeNull();
    expect(parseEvent({ ...vital, name: 'FID' })).toBeNull();
    expect(parseEvent({ ...vital, value: -1 })).toBeNull();
    expect(parseEvent({ ...vital, value: Number.NaN })).toBeNull();
    expect(parseEvent({ ...vital, t: 'constructor' })).toBeNull();
    expect(
      parseEvent({ t: 'error', page: 'home', message: 'x', file: '../../etc', count: 1 })
    ).toBeNull();
  });

  it('recusa o envelope fora do esquema', () => {
    expect(parseBeacon({ v: 2, events: [vital] })).toBeNull();
    expect(parseBeacon({ v: 1, events: [vital], ip: '1.2.3.4' })).toBeNull();
    expect(parseBeacon({ v: 1, events: [] })).toBeNull();
    expect(parseBeacon({ v: 1, events: Array(RUM_MAX_EVENTS + 1).fill(vital) })).toBeNull();
    expect(parseBeacon([vital])).toBeNull();
  });

  it('a mensagem de erro sai sem URL, e-mail nem números, mesmo vinda do cliente', () => {
    expect(normalizeErrorMessage('Falha em https://x.dev/a?b=1 para ana@ex.com no item 42')).toBe(
      'Falha em [url] para [email] no item 0'
    );
    const parsed = parseEvent({
      t: 'error',
      page: 'home',
      message: 'token 12345 de joao@ex.com',
      file: 'a.js',
      count: 1,
    });
    expect(parsed).toMatchObject({ message: 'token 0 de [email]' });
    expect(normalizeErrorMessage('<img src=x onerror=alert(1)>\u0007 em /showcase/segredo')).toBe(
      'img src=x onerror=alert(0) em [caminho]'
    );
    expect(normalizeErrorFile(`${SITE}/_astro/Layout.Ab1.js`, SITE)).toBe('Layout.Ab1.js');
    expect(normalizeErrorFile('https://outro.site/x.js', SITE)).toBe('externo');
    expect(normalizeErrorFile('', SITE)).toBe('inline');
  });

  it('o ponto leva o tipo de página e o peso, nunca IP nem caminho', () => {
    expect(rumPoint(vital as never, 10, 'production')).toEqual({
      indexes: ['home'],
      blobs: ['vital', 'home', 'LCP', 'good', 'navigate', 'production'],
      doubles: [1200, 10],
    });
  });

  it('o ambiente é sempre o último blob, sem mudar a posição dos outros (#515)', () => {
    const before = ['vital', 'home', 'LCP', 'good', 'navigate'];
    expect(rumPoint(vital as never, 10, 'beta').blobs).toEqual([...before, 'beta']);
    expect(rumPoint(vital as never, 10, 'production').blobs).toEqual([...before, 'production']);
  });
});

describe('handleRum: ambiente pelo host (#515)', () => {
  it('no host de beta os pontos levam `beta` no último blob', async () => {
    const { points, dataset } = sink();
    const beta = 'https://beta-gabi-archive.s2gabbriela.workers.dev';
    const request = new Request(`${beta}/api/rum`, {
      method: 'POST',
      headers: { origin: beta, 'cf-connecting-ip': '203.0.113.7' },
      body: beacon(vital),
    });
    expect((await handleRum(request, { config: on, dataset })).status).toBe(204);
    expect(points.map((p) => p.blobs.at(-1))).toEqual(['beta']);
  });

  it('em outro host (o do teste, fora do beta), `production`', async () => {
    const { points, dataset } = sink();
    await handleRum(post(beacon(vital)), { config: on, dataset });
    expect(points.map((p) => p.blobs.at(-1))).toEqual(['production']);
  });
});

describe('handleRum', () => {
  it('grava um ponto por evento válido e responde 204, sem o IP', async () => {
    const { points, dataset } = sink();
    const bad = { ...vital, id: 'x' };
    const response = await handleRum(post(beacon(vital, bad)), { config: on, dataset });
    expect(response.status).toBe(204);
    expect(points).toHaveLength(1);
    expect(points[0].doubles.at(-1)).toBe(10);
    expect(JSON.stringify(points)).not.toContain('203.0.113.7');
  });

  it('desligado, a rota não existe e nada é gravado', async () => {
    const { points, dataset } = sink();
    const response = await handleRum(post(beacon(vital)), {
      config: { enabled: false, sample: 1, allowNoLimit: true },
      dataset,
    });
    expect(response.status).toBe(404);
    expect(points).toHaveLength(0);
  });

  it('recusa outra origem ou sem origem', async () => {
    const { points, dataset } = sink();
    expect(
      (
        await handleRum(post(beacon(vital), { origin: 'https://evil.test' }), {
          config: on,
          dataset,
        })
      ).status
    ).toBe(403);
    const noOrigin = new Request(`${SITE}/api/rum`, { method: 'POST', body: beacon(vital) });
    expect((await handleRum(noOrigin, { config: on, dataset })).status).toBe(403);
    expect((await handleRum(new Request(`${SITE}/api/rum`), { config: on, dataset })).status).toBe(
      405
    );
    expect(points).toHaveLength(0);
  });

  it('recusa corpo acima do máximo, mesmo sem content-length', async () => {
    const big = 'x'.repeat(RUM_MAX_BYTES + 1);
    expect((await handleRum(post(big), { config: on })).status).toBe(413);
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(big));
        c.close();
      },
    });
    const chunked = new Request(`${SITE}/api/rum`, {
      method: 'POST',
      headers: { origin: SITE },
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect((await handleRum(chunked, { config: on })).status).toBe(413);
  });

  it('recusa JSON inválido ou fora do esquema', async () => {
    expect((await handleRum(post('{'), { config: on })).status).toBe(400);
    expect((await handleRum(post('{"v":1}'), { config: on })).status).toBe(400);
  });

  it('limita por IP: a chave é o IP, e acima do limite responde 429 sem gravar', async () => {
    const keys: string[] = [];
    let left = 2;
    const limiter: RateLimiter = {
      limit: async ({ key }) => {
        keys.push(key);
        left -= 1;
        return { success: left >= 0 };
      },
    };
    const { points, dataset } = sink();
    const deps = { config: on, dataset, limiter };
    expect((await handleRum(post(beacon(vital)), deps)).status).toBe(204);
    expect((await handleRum(post(beacon(vital)), deps)).status).toBe(204);
    expect((await handleRum(post(beacon(vital)), deps)).status).toBe(429);
    expect(keys).toEqual(['203.0.113.7', '203.0.113.7', '203.0.113.7']);
    expect(points).toHaveLength(2);
  });

  it('ligado sem o binding do limite, recusa tudo (falha fechada) fora do E2E', async () => {
    const { points, dataset } = sink();
    const config = { enabled: true, sample: 0.1, allowNoLimit: false };
    expect((await handleRum(post(beacon(vital)), { config, dataset })).status).toBe(503);
    expect(points).toHaveLength(0);
  });

  it('um beacon forjado com eventos repetidos vira um ponto por chave, e até 5 erros', async () => {
    const { points, dataset } = sink();
    const errors = Array.from({ length: 8 }, (_, i) => ({
      t: 'error',
      page: 'home',
      message: `erro ${'abcdefgh'[i]}`,
      file: 'a.js',
      count: 1,
    }));
    const body = beacon(...Array(10).fill(vital), ...errors);
    expect((await handleRum(post(body), { config: on, dataset })).status).toBe(204);
    expect(points.filter((p) => p.blobs[0] === 'vital')).toHaveLength(1);
    expect(points.filter((p) => p.blobs[0] === 'error')).toHaveLength(5);
  });

  it('a falha do WAE ou do limite não derruba a rota', async () => {
    const dataset = {
      writeDataPoint() {
        throw new Error('WAE fora');
      },
    };
    const limiter: RateLimiter = {
      limit: async () => {
        throw new Error('limite fora');
      },
    };
    expect((await handleRum(post(beacon(vital)), { config: on, dataset, limiter })).status).toBe(
      204
    );
  });
});

describe('fila do cliente', () => {
  it('soma mídias e long tasks por página, guarda até 5 erros distintos e esvazia ao enviar', () => {
    const queue = emptyQueue();
    addMedia(queue, 'showcase', 'image', 120.4, 1000);
    addMedia(queue, 'showcase', 'image', 300.6, 0);
    addLongTask(queue, 'home', 55);
    addLongTask(queue, 'home', 70);
    for (let i = 0; i < 8; i += 1) {
      addError(queue, 'home', `erro tipo ${String.fromCharCode(97 + i)}`, 'a.js');
    }
    addError(queue, 'home', 'erro tipo a', 'a.js');
    const body = drainQueue(queue);
    const parsed = parseBeacon(JSON.parse(body ?? 'null'));
    expect(parsed?.events).toEqual(
      expect.arrayContaining([
        {
          t: 'media',
          page: 'showcase',
          kind: 'image',
          count: 2,
          maxMs: 301,
          totalMs: 421,
          bytes: 1000,
        },
        { t: 'longtask', page: 'home', count: 2, totalMs: 125, maxMs: 70 },
        { t: 'error', page: 'home', message: 'erro tipo a', file: 'a.js', count: 2 },
      ])
    );
    expect(parsed?.events.filter((e) => e.t === 'error')).toHaveLength(5);
    expect(drainQueue(queue)).toBeNull();
  });

  it('no corte de 24 eventos, os 5 erros saem antes dos agregados (#241)', () => {
    const queue = emptyQueue();
    const pages = ['home', 'about', 'archive', 'branding', 'colagens', 'contato', 'trabalhos'];
    for (const page of pages) {
      for (const kind of ['image', 'gif', 'video'] as const) {
        addMedia(queue, page, kind, 100, 0);
      }
      addLongTask(queue, page, 60);
    }
    for (let i = 0; i < 5; i += 1) {
      addError(queue, 'home', `erro tipo ${String.fromCharCode(97 + i)}`, 'a.js');
    }
    expect(queue.media.size + queue.longtasks.size).toBeGreaterThan(RUM_MAX_EVENTS);
    const events = parseBeacon(JSON.parse(drainQueue(queue) ?? 'null'))?.events ?? [];
    expect(events).toHaveLength(RUM_MAX_EVENTS);
    expect(events.slice(0, 5).map((e) => e.t)).toEqual(Array(5).fill('error'));
  });

  it('não conta de novo o fetch que relê uma mídia já contada (amostra do hover, #656)', () => {
    const base = 'https://x.r2.dev/';
    const seen = new Set<string>();
    const hover = 'https://x.r2.dev/hover/langart.jpg';
    expect(mediaEntryKind({ name: hover, initiatorType: 'img' }, base, seen)).toBe('image');
    expect(mediaEntryKind({ name: hover, initiatorType: 'fetch' }, base, seen)).toBeNull();
    // Um novo `<img>` da mesma mídia ainda conta, como antes.
    expect(mediaEntryKind({ name: hover, initiatorType: 'img' }, base, seen)).toBe('image');
    // Um `fetch` de URL ainda não vista conta.
    const gif = 'https://x.r2.dev/home/flor.gif';
    expect(mediaEntryKind({ name: gif, initiatorType: 'fetch' }, base, seen)).toBe('gif');
    expect(
      mediaEntryKind(
        { name: 'https://x.r2.dev/catalogs/db.json', initiatorType: 'fetch' },
        base,
        seen
      )
    ).toBeNull();
    expect(
      mediaEntryKind({ name: 'https://outro.test/a.jpg', initiatorType: 'img' }, base, seen)
    ).toBeNull();
  });

  it('tipo de mídia pela extensão e amostragem só com o atributo do HTML', () => {
    expect(mediaKindOf('https://x.r2.dev/home/flor.gif')).toBe('gif');
    expect(mediaKindOf('https://x.r2.dev/projetos/a/capa.webp')).toBe('image');
    expect(mediaKindOf('https://x.r2.dev/catalogs/db.json')).toBeNull();
    const html = document.createElement('html');
    expect(rumSampleOf(html)).toBeNull();
    html.dataset.rumSample = '0.1';
    expect(rumSampleOf(html)).toBe(0.1);
  });
});

describe('janela parada da home (watchIdleHome)', () => {
  const setHidden = (hidden: boolean) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (hidden ? 'hidden' : 'visible'),
    });
    window.dispatchEvent(new Event('visibilitychange'));
  };
  const start = () => {
    vi.useFakeTimers();
    const queue = emptyQueue();
    watchIdleHome(queue, { count: null, supported: false });
    return queue;
  };
  afterEach(() => {
    setHidden(false);
    vi.useRealTimers();
  });

  it('depois da espera e da janela, grava um idle (-1 onde o navegador não mede)', () => {
    expect(location.pathname).toBe('/');
    const queue = start();
    vi.advanceTimersByTime(IDLE_QUIET_MS + IDLE_WINDOW_MS);
    expect(queue.idle).toEqual([
      {
        t: 'idle',
        page: 'home',
        windowMs: IDLE_WINDOW_MS,
        frames: -1,
        framesMs: 0,
        longtasks: -1,
        animations: 0,
      },
    ]);
    // Uma vez por visita.
    vi.advanceTimersByTime(3 * (IDLE_QUIET_MS + IDLE_WINDOW_MS));
    expect(queue.idle).toHaveLength(1);
  });

  it('entrada do visitante no meio da janela recomeça a espera', () => {
    const queue = start();
    vi.advanceTimersByTime(IDLE_QUIET_MS + IDLE_WINDOW_MS / 2);
    window.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(IDLE_WINDOW_MS);
    expect(queue.idle).toHaveLength(0);
    vi.advanceTimersByTime(IDLE_QUIET_MS + IDLE_WINDOW_MS);
    expect(queue.idle).toHaveLength(1);
  });

  it('aba oculta no meio da janela descarta a janela; recomeça quando volta', () => {
    const queue = start();
    vi.advanceTimersByTime(IDLE_QUIET_MS + IDLE_WINDOW_MS / 2);
    setHidden(true);
    vi.advanceTimersByTime(3 * (IDLE_QUIET_MS + IDLE_WINDOW_MS));
    expect(queue.idle).toHaveLength(0);
    setHidden(false);
    vi.advanceTimersByTime(IDLE_QUIET_MS + IDLE_WINDOW_MS);
    expect(queue.idle).toHaveLength(1);
  });
});

describe('normalização de mensagens longas', () => {
  it('uma mensagem enorme sem espaços não custa tempo quadrático e o schema recusa a longa', () => {
    for (const unit of ['a', 'a@', 'x']) {
      expect(normalizeErrorMessage(unit.repeat(8000 / unit.length)).length).toBeLessThanOrEqual(
        120
      );
      // Dez vezes maior não custa mais que dez mensagens menores (#746: razão, não teto em ms).
      const ratio = growthRatio((size) => {
        const message = unit.repeat(size);
        return () => normalizeErrorMessage(message);
      }, 800 / unit.length);
      expect(ratio, unit).toBeLessThan(LINEAR_RATIO_MAX);
    }
    expect(
      parseEvent({ t: 'error', page: 'home', message: 'a'.repeat(121), file: 'a.js', count: 1 })
    ).toBeNull();
    expect(normalizeErrorMessage('C:\\Users\\maria\\x.js falhou')).toBe('[caminho] falhou');
  });
});

describe('normalização de mensagens: bordas (#241)', () => {
  it('dígitos de qualquer sistema viram 0', () => {
    expect(normalizeErrorMessage('pedido ٩٨٧ e cartão １２３４ falharam')).toBe(
      'pedido 0 e cartão 0 falharam'
    );
  });

  it('e-mail com @ fullwidth também sai', () => {
    expect(normalizeErrorMessage('conta joao＠gmail.com bloqueada')).toBe(
      'conta [email] bloqueada'
    );
  });

  it('o corte da entrada não deixa a parte local de um e-mail partido logo depois do @', () => {
    const message = `erro${' '.repeat(496)}maria.souza@gmail.com`;
    expect(message.indexOf('@')).toBe(511);
    expect(normalizeErrorMessage(message)).toBe('erro');
  });

  it('o corte da entrada mantém o último termo quando ele termina antes do corte', () => {
    const message = `erro${' '.repeat(502)}falhou ${'x'.repeat(100)}`;
    expect(message.indexOf('falhou') + 'falhou'.length).toBe(512);
    expect(normalizeErrorMessage(message)).toBe('erro falhou');
  });
});

describe('normalização de mensagens: formas de compatibilidade (#287)', () => {
  it.each([
    ['﹫ (small commercial at)', 'conta maria﹫gmail.com bloqueada', 'conta [email] bloqueada'],
    ['＠ (fullwidth)', 'conta joao＠x.com bloqueada', 'conta [email] bloqueada'],
    ['² (sobrescrito)', 'pedido ²³ falhou', 'pedido 0 falhou'],
    ['① (circulado)', 'pedido ① falhou', 'pedido 0 falhou'],
    ['１ (fullwidth)', 'pedido １２３ falhou', 'pedido 0 falhou'],
    ['٩ (árabe-índico)', 'pedido ٩٨٧ falhou', 'pedido 0 falhou'],
  ])('%s sai', (_variant, message, expected) => {
    expect(normalizeErrorMessage(message)).toBe(expected);
  });

  it.each([
    ['¨ antes do @', 'conta maria.souza¨@gmail.com bloqueada', 'conta [email] bloqueada'],
    ['¯ num caminho', 'falhou em /home/maria¯silva agora', 'falhou em [caminho] agora'],
  ])('o NFKC não parte o termo (%s)', (_variant, message, expected) => {
    expect(normalizeErrorMessage(message)).toBe(expected);
  });

  it('o NFKC que alonga o texto passa por um novo corte, sem partir o e-mail no fim', () => {
    // 347 caracteres na entrada; o NFKC troca cada `Ⅻ` por `XII` e põe o `@` na posição 511.
    const message = `erro${' '.repeat(233)}/${'Ⅻ'.repeat(87)} maria.souza@gmail.com`;
    expect(message.length).toBeLessThanOrEqual(512);
    expect(message.normalize('NFKC').indexOf('@')).toBe(511);
    expect(normalizeErrorMessage(message)).toBe('erro [caminho]');
  });
});

describe('normalização de mensagens: @, surrogates e idempotência (#322)', () => {
  it.each([
    ['@@', 'conta maria.souza@@gmail.com bloqueada'],
    ['dois @', 'conta a@b@gmail.com bloqueada'],
    ['espaço antes do @', 'conta maria @gmail.com bloqueada'],
    ['espaço depois do @', 'conta maria@ gmail.com bloqueada'],
    ['espaços dos dois lados', 'conta maria  @  gmail.com bloqueada'],
    ['NBSP', 'conta maria\u00a0@gmail.com bloqueada'],
    ['U+3000', 'conta maria\u3000@\u3000gmail.com bloqueada'],
    ['U+FEFF', 'conta maria\ufeff@gmail.com bloqueada'],
    ['espaço e zero-width', 'conta maria \u200b@gmail.com bloqueada'],
    ['U+2007 (\\p{Zs})', 'conta maria\u2007@\u2007gmail.com bloqueada'],
    ['Hangul filler (U+3164)', 'conta maria \u3164@gmail.com bloqueada'],
    [
      'Hangul fillers U+115F, U+1160 e U+FFA0',
      'conta maria \u115f\u1160\uffa0@gmail.com bloqueada',
    ],
    ['Braille em branco (U+2800)', 'conta maria \u2800@gmail.com bloqueada'],
    ['marca combinante solta (U+0301)', 'conta maria \u0301@gmail.com bloqueada'],
    ['branco e marca misturados', 'conta maria \u3164\u0301 \u200b\u0301@gmail.com bloqueada'],
    ['<', 'conta maria <@gmail.com bloqueada'],
    ['>', 'conta maria >@gmail.com bloqueada'],
    ['aspas em volta do @', 'conta maria "@" gmail.com bloqueada'],
    ['aspas simples', "conta maria '@gmail.com bloqueada"],
  ])('e-mail com %s sai inteiro', (_variant, message) => {
    expect(normalizeErrorMessage(message)).toBe('conta [email] bloqueada');
  });

  it('o corte da entrada tira a parte local quando o @ vem depois de espaços', () => {
    const message = `erro${' '.repeat(503)}maria   @gmail.com`;
    expect(message.indexOf('maria') + 'maria'.length).toBe(512);
    expect(normalizeErrorMessage(message)).toBe('erro');
  });

  it.each([
    ['espaço no fim do corte e @ logo depois', 502, 'maria @gmail.com'],
    ['corte no meio dos espaços', 500, 'maria   @gmail.com'],
    ['corte logo depois do @', 501, 'maria @gmail.com'],
    ['corte logo depois do @, com dois espaços', 500, 'maria  @gmail.com'],
    ['corte depois do espaço que segue o @', 500, 'maria @ gmail.com'],
    ['corte no meio do domínio', 499, 'maria @gmail.com'],
    ['zero-width antes do @', 497, 'maria \u200b@gmail.com'],
    ['soft hyphen antes do @', 497, 'maria \u00ad@gmail.com'],
    ['＠ (fullwidth) depois do espaço', 497, 'maria ＠gmail.com'],
    ['﹫ espaçado', 500, 'maria ﹫ gmail.com'],
    ['Hangul filler antes do @', 497, 'maria \u3164@gmail.com'],
    ['Braille em branco antes do @', 497, 'maria \u2800@gmail.com'],
  ])('o corte da entrada tira a parte local (%s)', (_variant, pad, tail) => {
    const message = `erro${' '.repeat(pad)}${tail}`;
    expect(message.length).toBeGreaterThan(512);
    expect(normalizeErrorMessage(message)).not.toContain('maria');
  });

  it('trailingTermStart corta onde a expressão de antes cortava, em todo texto curto (#645)', () => {
    const before = /[^\s@\uFF20\uFE6B]*(?:\s*[@\uFF20\uFE6B][^\s@\uFF20\uFE6B]*)*\s*$/;
    // Os outros espaços e o `@` pequeno contam igual.
    const all = ['b a \u00A0\uFE6B\u3000c', 'b a\n@\t', 'b maria @ x\uFEFF'];
    let texts = [''];
    for (let length = 0; length <= 7; length += 1) {
      all.push(...texts);
      texts = texts.flatMap((text) => ['a', ' ', '@', '\uFF20'].map((char) => text + char));
    }
    const different = all.filter(
      (text) => text.slice(0, trailingTermStart(text)) !== text.replace(before, '')
    );
    expect(different).toEqual([]);
  });

  it('trailingTermStart é linear (#645)', () => {
    // Os piores casos da expressão de antes, quadrática: ~1,8 ms em 512 caracteres, e mais de um
    // segundo em 16 mil. A prova compara tamanhos, e não um teto em ms, que reprovava com a máquina
    // carregada (#746): a quadrática dá uma razão perto de 10.
    for (const unit of ['a@', '@', 'a', 'a @', ' ']) {
      for (const text of [
        (n: number) => `${unit.repeat(n)} b`,
        (n: number) => `b ${unit.repeat(n)}`,
      ]) {
        const ratio = growthRatio((size) => {
          const input = text(size);
          return () => trailingTermStart(input);
        }, 100);
        expect(ratio, text(1)).toBeLessThan(LINEAR_RATIO_MAX);
      }
    }
  });

  it('o corte da entrada com muitos @ num termo não retrocede em tempo exponencial', () => {
    // A mensagem tem sempre o mesmo tamanho, acima do corte de 512: só a quantidade de `a@` no
    // termo cortado muda, de 25 para 250. Linear, a razão fica perto de 0,1 (dez mensagens contra
    // uma); exponencial, explode (#746: razão, não teto em ms).
    const ratio = growthRatio((pairs) => {
      const message = `erro ${'w '.repeat(253 - pairs)}${'a@'.repeat(pairs)} ${'x'.repeat(20)}`;
      return () => normalizeErrorMessage(message);
    }, 25);
    // Teto próprio, abaixo do LINEAR_RATIO_MAX: o trabalho total do lado pequeno é dez vezes o do
    // grande, então a razão normal é ~0,1, e o teto de 1 dá folga de 10×. Com o teto de 3, um custo
    // quadrático na quantidade de pares, somado ao resto da normalização, ainda podia passar.
    expect(ratio).toBeLessThan(1);
  });

  it('o corte de 512 não parte um par surrogate', () => {
    const message = `erro ${'😀'.repeat(300)}`;
    expect(message.slice(511, 513)).toBe('😀');
    const result = normalizeErrorMessage(message);
    expect(result.isWellFormed()).toBe(true);
    expect(result).toBe('erro');
  });

  it('o corte de 120 não parte um par surrogate nem deixa espaço no fim', () => {
    const emoji = normalizeErrorMessage(`${'a'.repeat(119)}😀 falhou`);
    expect(emoji.isWellFormed()).toBe(true);
    expect(emoji).toBe('a'.repeat(119));
    expect(normalizeErrorMessage(`${'a'.repeat(119)} falhou`)).toBe('a'.repeat(119));
  });

  it.each([
    ['modificador espaçado', 'erro a¨b falhou'],
    ['marca combinante depois de aspas', 'erro a"\u0308 falhou'],
    ['dígitos separados por marcação', 'pedido 1"2<3 falhou'],
    ['espaço no corte de 120', `${'a'.repeat(119)} falhou`],
    ['par surrogate no corte de 120', `${'a'.repeat(119)}😀 falhou`],
    ['e-mail com espaço', 'conta maria @ gmail.com bloqueada'],
    ['caminho e URL', 'falhou em C:\\Users\\maria e https://x.dev/a?b=1'],
  ])('é idempotente (%s)', (_variant, message) => {
    const once = normalizeErrorMessage(message);
    expect(normalizeErrorMessage(once)).toBe(once);
  });

  it('o modificador espaçado sai já composto', () => {
    expect(normalizeErrorMessage('erro a¨b falhou')).toBe('erro äb falhou');
  });
});

describe('normalização de mensagens: brancos, marcação e barras Unicode (#442)', () => {
  it.each([
    ['∕ (division slash)', 'erro C:\u2215Users\u2215maria falhou', 'erro [caminho] falhou'],
    ['⁄ (fraction slash)', 'erro \u2044home\u2044maria falhou', 'erro [caminho] falhou'],
    ['⧸ (big solidus)', 'erro \u29f8home\u29f8maria falhou', 'erro [caminho] falhou'],
    [
      'as duas da issue',
      'erro C:\u2215Users\u2215maria e \u2044home\u2044maria',
      'erro [caminho] e [caminho]',
    ],
  ])('caminho com barra que o NFKC não dobra sai inteiro (%s)', (_variant, message, expected) => {
    expect(normalizeErrorMessage(message)).toBe(expected);
  });

  it.each([
    ['caminho com espaço', 'falhou em /Users/Maria Souza', 'falhou em [caminho] Souza'],
    ['nome antes do e-mail', 'Maria Souza <maria@x.com>', 'Maria Souza [email]'],
  ])(
    'limite documentado: não há como saber onde o nome acaba (%s)',
    (_variant, message, expected) => {
      expect(normalizeErrorMessage(message)).toBe(expected);
    }
  );

  it.each([
    ['Hangul filler', 'conta maria \u3164@gmail.com bloqueada'],
    ['marca combinante solta', 'conta maria \u0301@gmail.com bloqueada'],
    ['marcação antes do @', 'conta maria "@" gmail.com bloqueada'],
    ['barras Unicode', 'erro C:\u2215Users\u2215maria e \u2044home\u2044maria'],
  ])('é idempotente (%s)', (_variant, message) => {
    const once = normalizeErrorMessage(message);
    expect(normalizeErrorMessage(once)).toBe(once);
  });
});
