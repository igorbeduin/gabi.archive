// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Cabeçalhos de segurança do HTML do site (#554): o teste roda o próprio `onRequest` do middleware,
// com o Worker (`cloudflare:workers`) e o `defineMiddleware` do Astro trocados por dublês, e confere
// cada saída dele. Os cabeçalhos no Worker de verdade estão no `security-headers.spec.ts`.

const worker = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));
vi.mock('cloudflare:workers', () => worker);
vi.mock('astro:middleware', () => ({ defineMiddleware: (fn: unknown) => fn }));

import { DbUnavailableError } from '@gabi/catalog/fetch';
import { SECURITY_HEADERS, withSecurityHeaders } from '../../src/lib/security-headers';
import { onRequest } from '../../src/middleware';

const ORIGIN = 'https://gabi.test';
const EXPECTED = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "frame-ancestors 'none'",
  'referrer-policy': 'strict-origin-when-cross-origin',
};

function contextFor(pathname: string, acceptLanguage = 'pt-BR') {
  return {
    request: new Request(`${ORIGIN}${pathname}`, {
      headers: { 'accept-language': acceptLanguage },
    }),
    url: new URL(pathname, ORIGIN),
    originPathname: pathname,
    cookies: { get: () => undefined },
    locals: {},
  };
}

type Context = ReturnType<typeof contextFor>;

/** Roda o middleware; `next` é a rota (a página, o endpoint ou o erro). */
async function run(context: Context, next: () => Promise<Response>): Promise<Response> {
  const handler = onRequest as unknown as (
    ctx: Context,
    next: () => Promise<Response>
  ) => Promise<Response>;
  return handler(context, next);
}

const page =
  (status = 200, headers: Record<string, string> = {}) =>
  async () =>
    new Response('<!doctype html><p>oi</p>', {
      status,
      headers: { 'content-type': 'text/html', ...headers },
    });

/** Os três cabeçalhos da resposta; `null` = ausente. */
const securityOf = (response: Response) =>
  Object.fromEntries(Object.keys(EXPECTED).map((name) => [name, response.headers.get(name)]));

const ABSENT = Object.fromEntries(Object.keys(EXPECTED).map((name) => [name, null]));

beforeEach(() => {
  worker.env = {};
});

describe('middleware: cabeçalhos de segurança em todo HTML (#554)', () => {
  it('os valores decididos na triagem', () => {
    expect(SECURITY_HEADERS).toEqual(EXPECTED);
  });

  it.each(['/', '/about', '/en', '/en/about'])('página %s', async (pathname) => {
    const response = await run(contextFor(pathname), page());
    expect(response.status).toBe(200);
    expect(securityOf(response)).toEqual(EXPECTED);
    expect(await response.text()).toContain('oi');
  });

  it('não tira os cabeçalhos que o middleware já punha no PT', async () => {
    const response = await run(contextFor('/about'), page());
    expect(response.headers.get('vary')).toBe('Accept-Language, Cookie');
    expect(response.headers.get('cache-control')).toBe('private');
  });

  it.each(['/nao-existe', '/en/nao-existe'])('404 de %s', async (pathname) => {
    const response = await run(contextFor(pathname), page(404));
    expect(response.status).toBe(404);
    expect(securityOf(response)).toEqual(EXPECTED);
  });

  it('segunda passada (rewrite para a 404): continua e não duplica', async () => {
    const context = contextFor('/showcase/nao-existe');
    const response = await run(context, () => run(context, page(404)));
    expect(securityOf(response)).toEqual(EXPECTED);
  });

  it('503 do banco fora do ar', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await run(contextFor('/about'), async () => {
      throw new DbUnavailableError('db.json', 'fora do ar');
    });
    expect(response.status).toBe(503);
    expect(securityOf(response)).toEqual(EXPECTED);
    log.mockRestore();
  });

  it('redirect do idioma, sem perder o que ele já tinha', async () => {
    const next = vi.fn(page());
    const response = await run(contextFor('/about', 'en-US,en;q=0.9'), next);
    expect(next).not.toHaveBeenCalled();
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('/en/about');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(securityOf(response)).toEqual(EXPECTED);
  });

  it('com as métricas ligadas, a resposta que sai embrulhada mantém os cabeçalhos', async () => {
    const writeDataPoint = vi.fn();
    worker.env = { GABI_BACKEND: { writeDataPoint }, GABI_METRICS_SAMPLE: '1' };
    const response = await run(contextFor('/about'), page());
    await response.text();
    expect(writeDataPoint).toHaveBeenCalledOnce();
    expect(securityOf(response)).toEqual(EXPECTED);
  });

  it('erro não tratado sobe como antes', async () => {
    await expect(
      run(contextFor('/about'), async () => {
        throw new TypeError('bug');
      })
    ).rejects.toThrow('bug');
  });
});

describe('middleware: o que não é HTML fica como estava (#554)', () => {
  it.each([
    ['/api/rum', 204, undefined],
    ['/api/rum', 200, 'application/json'],
    ['/robots.txt', 200, 'text/plain; charset=utf-8'],
    ['/sitemap.xml', 200, 'application/xml'],
  ])('%s (%i, %s)', async (pathname, status, type) => {
    const response = await run(
      contextFor(pathname),
      async () =>
        new Response(status === 204 ? null : 'x', {
          status,
          headers: type ? { 'content-type': type } : undefined,
        })
    );
    expect(securityOf(response)).toEqual(ABSENT);
  });
});

describe('withSecurityHeaders (#554)', () => {
  const securedFrom = (status: number, type?: string) =>
    securityOf(
      withSecurityHeaders(
        new Response(null, { status, headers: type ? { 'content-type': type } : undefined })
      )
    );

  it('HTML com charset e em maiúsculas conta como HTML', () => {
    expect(securedFrom(200, 'text/html; charset=utf-8')).toEqual(EXPECTED);
    expect(securedFrom(200, 'Text/HTML')).toEqual(EXPECTED);
  });

  it('redirect conta, 304 não', () => {
    for (const status of [301, 302, 303, 307, 308]) {
      expect(securedFrom(status), String(status)).toEqual(EXPECTED);
    }
    expect(securedFrom(304)).toEqual(ABSENT);
  });
});
