import { describe, expect, it } from 'vitest';
import {
  countingBucket,
  type DataPoint,
  firstPass,
  pageTypeOf,
  type R2Stats,
  recordSafely,
  requestPoint,
  sampleRate,
  timedReader,
  withRequestMetrics,
} from '../../src/lib/metrics';

// Métricas de back do site (#160, ADR 015): formato do evento, nada sensível, falha fechada.
const fresh = (): R2Stats => ({ reads: 0, bytes: 0, ms: 0, indexMs: 0 });
const sink = () => {
  const points: DataPoint[] = [];
  return { points, dataset: { writeDataPoint: (p: DataPoint) => points.push(p) } };
};

describe('pageTypeOf', () => {
  it('tipo de página sem idioma, slug nem query', () => {
    expect(pageTypeOf('/')).toBe('home');
    expect(pageTypeOf('/en')).toBe('home');
    expect(pageTypeOf('/showcase/um-projeto-secreto')).toBe('showcase');
    expect(pageTypeOf('/en/showcase/x')).toBe('showcase');
    expect(pageTypeOf('/archive')).toBe('archive');
    expect(pageTypeOf('/wp-admin/x.php')).toBe('outra');
  });
});

describe('countingBucket e timedReader', () => {
  it('conta leituras e bytes sem mudar o resultado', async () => {
    const stats = fresh();
    const bucket = countingBucket(
      {
        get: async (key: string) =>
          key === 'falta' ? null : { size: 120, json: async <T>() => ({ key }) as T },
      },
      stats
    );
    expect(await (await bucket.get('a'))?.json()).toEqual({ key: 'a' });
    expect(await bucket.get('falta')).toBeNull();
    expect(stats).toMatchObject({ reads: 2, bytes: 120 });
  });

  it('mede cada documento (get e corpo), com o índice à parte, e não engole o erro', async () => {
    let t = 0;
    const stats = fresh();
    const reader = timedReader(
      async (path: string) => {
        t += path === 'db.json' ? 5 : 3;
        if (path === 'quebra') {
          throw new Error('R2 fora');
        }
        return { path };
      },
      stats,
      () => t
    );
    expect(await reader('db.json')).toEqual({ path: 'db.json' });
    expect(await reader('site.json')).toEqual({ path: 'site.json' });
    await expect(reader('quebra')).rejects.toThrow('R2 fora');
    expect(stats).toMatchObject({ ms: 11, indexMs: 5 });
  });
});

describe('requestPoint', () => {
  it('segue o esquema do ADR e não leva caminho exato, query nem método estranho', () => {
    const point = requestPoint({
      pathname: '/showcase/nome-do-cliente?email=a@b.com',
      method: 'PROPFIND',
      host: 'localhost',
      status: 200,
      durationMs: 42,
      r2: { reads: 3, bytes: 900, ms: 12, indexMs: 4 },
    });
    expect(point).toEqual({
      indexes: ['showcase'],
      blobs: ['request', 'showcase', 'OUTRO', 'production'],
      doubles: [200, 42, 3, 900, 12, 4, 1],
    });
    expect(JSON.stringify(point)).not.toMatch(/cliente|@|email/);
  });
});

describe('withRequestMetrics', () => {
  it('grava o evento e devolve a resposta', async () => {
    const { points, dataset } = sink();
    const response = await withRequestMetrics(
      { pathname: '/', method: 'GET', host: 'localhost' },
      dataset,
      fresh(),
      async () => new Response('ok', { status: 200 })
    );
    expect(response.status).toBe(200);
    // O evento sai quando o corpo termina (streaming do Astro).
    expect(await response.text()).toBe('ok');
    expect(points[0]?.blobs).toEqual(['request', 'home', 'GET', 'production']);
  });

  it('o host de beta marca o ponto com `beta` no último blob (#515)', async () => {
    const { points, dataset } = sink();
    const response = await withRequestMetrics(
      { pathname: '/', method: 'GET', host: 'beta-gabi-archive.s2gabbriela.workers.dev' },
      dataset,
      fresh(),
      async () => new Response('ok', { status: 200 })
    );
    await response.text();
    expect(points[0]?.blobs).toEqual(['request', 'home', 'GET', 'beta']);
  });

  it('o handler que lança grava status 500 e o erro segue', async () => {
    const { points, dataset } = sink();
    await expect(
      withRequestMetrics(
        { pathname: '/', method: 'GET', host: 'localhost' },
        dataset,
        fresh(),
        async () => {
          throw new Error('quebrou');
        }
      )
    ).rejects.toThrow('quebrou');
    expect(points[0]?.doubles[0]).toBe(500);
  });

  it('o WAE que falha não derruba a rota; sem binding não grava', async () => {
    const broken = {
      writeDataPoint: () => {
        throw new Error('WAE fora');
      },
    };
    const response = await withRequestMetrics(
      { pathname: '/', method: 'GET', host: 'localhost' },
      broken,
      fresh(),
      async () => new Response('ok')
    );
    expect(response.status).toBe(200);
    expect(() =>
      recordSafely(
        undefined,
        requestPoint({
          pathname: '/',
          method: 'GET',
          host: 'localhost',
          status: 200,
          durationMs: 1,
          r2: fresh(),
        })
      )
    ).not.toThrow();
  });
});

describe('amostragem e streaming (#160, review de segurança)', () => {
  it('a taxa vem de GABI_METRICS_SAMPLE; outra e 404 no máximo 10%', () => {
    expect(sampleRate('/', undefined)).toBe(1);
    expect(sampleRate('/', '0.25')).toBe(0.25);
    expect(sampleRate('/', 'lixo')).toBe(1);
    expect(sampleRate('/', '7')).toBe(1);
    expect(sampleRate('/wp-login.php', undefined)).toBe(0.1);
    expect(sampleRate('/404', '0.05')).toBe(0.05);
    // Variável vazia por engano não desliga as métricas.
    expect(sampleRate('/', '')).toBe(1);
    expect(sampleRate('/', '  ')).toBe(1);
  });

  it('fora da amostra não grava; dentro, o ponto leva o peso 1/taxa', async () => {
    const { points, dataset } = sink();
    const run = async () => new Response(null, { status: 302 });
    await withRequestMetrics(
      { pathname: '/', method: 'GET', host: 'localhost' },
      dataset,
      fresh(),
      run,
      {
        rate: 0.25,
        random: () => 0.9,
      }
    );
    expect(points).toHaveLength(0);
    await withRequestMetrics(
      { pathname: '/', method: 'GET', host: 'localhost' },
      dataset,
      fresh(),
      run,
      {
        rate: 0.25,
        random: () => 0.1,
      }
    );
    expect(points[0]?.doubles[6]).toBe(4);
  });

  it('grava só quando o corpo termina, com as leituras feitas durante o streaming', async () => {
    const { points, dataset } = sink();
    const stats = fresh();
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode('<html>'));
        await gate;
        // Componente filho lendo o banco depois que a resposta já começou.
        stats.reads += 2;
        stats.bytes += 500;
        controller.enqueue(new TextEncoder().encode('</html>'));
        controller.close();
      },
    });
    const response = await withRequestMetrics(
      { pathname: '/archive', method: 'GET', host: 'localhost' },
      dataset,
      stats,
      async () => new Response(body, { status: 200, headers: { 'x-a': '1' } })
    );
    expect(points).toHaveLength(0);
    expect(response.headers.get('x-a')).toBe('1');
    release();
    expect(await response.text()).toBe('<html></html>');
    expect(points).toHaveLength(1);
    expect(points[0]?.doubles.slice(2, 4)).toEqual([2, 500]);
  });

  it('um 404 fica no teto de 10% mesmo numa URL de página conhecida', async () => {
    const { points, dataset } = sink();
    const run = async () => new Response(null, { status: 404 });
    const pass = { pathname: '/showcase/inexistente', method: 'GET', host: 'localhost' };
    await withRequestMetrics(pass, dataset, fresh(), run, { rate: 1, random: () => 0.5 });
    expect(points).toHaveLength(0);
    await withRequestMetrics(pass, dataset, fresh(), run, { rate: 1, random: () => 0.05 });
    expect(points[0]?.doubles[0]).toBe(404);
    expect(points[0]?.doubles[6]).toBe(10);
  });

  it('um erro no meio do streaming grava status 500 e o erro segue', async () => {
    const { points, dataset } = sink();
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error('banco caiu no Layout'));
      },
    });
    const response = await withRequestMetrics(
      { pathname: '/archive', method: 'GET', host: 'localhost' },
      dataset,
      fresh(),
      async () => new Response(body, { status: 200 })
    );
    await expect(response.text()).rejects.toThrow('banco caiu no Layout');
    expect(points).toHaveLength(1);
    expect(points[0]?.doubles[0]).toBe(500);
  });

  it('a segunda passada da mesma requisição não mede (rewrite ou página de erro)', () => {
    const request = {};
    const locals: { metricsStats?: R2Stats } = {};
    expect(firstPass(request, locals)).toBe(true);
    locals.metricsStats = fresh();
    // Astro.rewrite: mesmo locals.
    expect(firstPass({}, locals)).toBe(false);
    // Página de erro do Astro: locals novo, mesmo Request.
    expect(firstPass(request, {})).toBe(false);
    expect(firstPass({}, {})).toBe(true);
  });
});
