import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import {
  bucketDbReader,
  createDb,
  DbDocumentInvalidError,
  DbDocumentMissingError,
  DbUnavailableError,
  httpDbReader,
} from '@gabi/catalog/fetch';
import { isLocaleNeutralPath, LOCALE_COOKIE, localeFromPath, localeRedirect } from './lib/i18n';
import {
  countingBucket,
  firstPass,
  type R2Stats,
  sampleRate,
  timedReader,
  withRequestMetrics,
} from './lib/metrics';
import { RUM_PATH, rumSampleForPage } from './lib/rum';
import { withSecurityHeaders } from './lib/security-headers';

/**
 * One database reader per request (ADR 011): the R2 binding in production,
 * an HTTP base where there is no binding (the public R2 URL in dev; in the
 * E2E, the git mirror on `localhost:4399`, #191, or the bucket again with
 * `E2E_R2_DB=1`). Documents are memoised for this request only.
 */
export const onRequest = defineMiddleware((context, next) => {
  // Métricas de back (#160, ADR 015): tipo de página, status, duração e leituras do R2. Um
  // `Astro.rewrite('/404')` ou a página de erro rodam o middleware de novo: a segunda passada não
  // mede outra vez.
  const nested = !firstPass(context.request, context.locals);
  const stats: R2Stats = context.locals.metricsStats ?? { reads: 0, bytes: 0, ms: 0, indexMs: 0 };
  context.locals.metricsStats = stats;
  const handle = async (): Promise<Response> => {
    // First visit (or a saved EN choice) on a PT page: answer with the EN page
    // before rendering anything, so there is no flash (#70, ADR 014).
    if (context.request.method === 'GET' || context.request.method === 'HEAD') {
      const target = localeRedirect({
        pathname: context.url.pathname,
        search: context.url.search,
        cookie: context.cookies.get(LOCALE_COOKIE)?.value,
        acceptLanguage: context.request.headers.get('accept-language'),
      });
      if (target) {
        return new Response(null, {
          status: 302,
          headers: {
            location: target,
            vary: 'Accept-Language, Cookie',
            'cache-control': 'private, no-store',
          },
        });
      }
    }

    // Only the `production` environment binds the bucket (wrangler.jsonc).
    const bucket = env.R2_BUCKET;
    context.locals.db = createDb(
      timedReader(bucket ? bucketDbReader(countingBucket(bucket, stats)) : httpDbReader(), stats)
    );
    // From the URL the visitor asked for: a rewrite to `/404` keeps the locale.
    context.locals.locale = localeFromPath(context.originPathname ?? context.url.pathname);
    // RUM (#161): o layout só põe a amostragem no HTML com `RUM_ENABLED=true`.
    context.locals.rumSample = rumSampleForPage(env);

    try {
      const response = await next();
      // Sem prefixo, a mesma URL pode responder EN (redirect) ou PT conforme o
      // navegador e o cookie: nenhum cache compartilhado pode guardar o PT.
      if (context.locals.locale === 'pt' && !isLocaleNeutralPath(context.url.pathname)) {
        response.headers.append('vary', 'Accept-Language, Cookie');
        if (!response.headers.has('cache-control')) {
          response.headers.set('cache-control', 'private');
        }
      }
      return response;
    } catch (err) {
      // Documento inválido (#475) também: existe, só está quebrado, e o conserto é do dono. O log
      // diz o documento e os campos, sem valores (`DbDocumentInvalidError`).
      if (
        err instanceof DbUnavailableError ||
        err instanceof DbDocumentMissingError ||
        err instanceof DbDocumentInvalidError
      ) {
        console.error(err);
        return new Response(UNAVAILABLE_HTML, {
          status: 503,
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
            'retry-after': '30',
          },
        });
      }
      throw err;
    }
  };
  // Ponto único dos cabeçalhos de segurança (#554): toda resposta do `handle` passa por aqui. O que
  // escapa não é documento do site: um erro não tratado sobe, e o Astro responde um 500 sem corpo (não
  // há `500.astro`); o 400, o 403 e o 301 (308 fora do GET) de barras duplicadas que o Astro responde antes daqui não
  // têm corpo ou saem como texto puro.
  const run = async () => withSecurityHeaders(await handle());
  // O beacon do RUM (#161) já é medido no `gabi_rum`: não vira `outra` nas métricas de back.
  if (nested || context.url.pathname === RUM_PATH) {
    return run();
  }
  return withRequestMetrics(
    { pathname: context.url.pathname, method: context.request.method, host: context.url.hostname },
    env.GABI_BACKEND,
    stats,
    run,
    { rate: sampleRate(context.url.pathname, env.GABI_METRICS_SAMPLE) }
  );
});

// Sem conteúdo do mirror: se o R2 não responde, ou o documento está ausente ou inválido, o site
// diz isso (#48, #475).
const UNAVAILABLE_HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>gabi.archive</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f2f2f2;color:#1a1a1a;font:16px/1.4 system-ui,sans-serif;text-align:center}</style></head><body><p>O site está fora do ar por um instante.<br>Volte em alguns segundos.</p></body></html>`;
