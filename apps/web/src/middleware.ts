import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import {
  bucketDbReader,
  createDb,
  DbDocumentMissingError,
  DbUnavailableError,
  httpDbReader,
} from '@gabi/catalog/fetch';
import { LOCALE_COOKIE, localeFromPath, localeRedirect } from './lib/i18n';

/**
 * One database reader per request (ADR 011): the R2 binding in production,
 * the public R2 URL where there is no binding (dev, E2E). Documents are
 * memoised for this request only.
 */
export const onRequest = defineMiddleware(async (context, next) => {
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
  context.locals.db = createDb(bucket ? bucketDbReader(bucket) : httpDbReader());
  // From the URL the visitor asked for: a rewrite to `/404` keeps the locale.
  context.locals.locale = localeFromPath(context.originPathname ?? context.url.pathname);

  try {
    const response = await next();
    // Sem prefixo, a mesma URL pode responder EN (redirect) ou PT conforme o
    // navegador e o cookie: nenhum cache compartilhado pode guardar o PT.
    if (context.locals.locale === 'pt' && !context.url.pathname.startsWith('/_')) {
      response.headers.append('vary', 'Accept-Language, Cookie');
      if (!response.headers.has('cache-control')) {
        response.headers.set('cache-control', 'private');
      }
    }
    return response;
  } catch (err) {
    if (err instanceof DbUnavailableError || err instanceof DbDocumentMissingError) {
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
});

// Sem conteúdo do mirror: se o R2 não responde, o site diz isso (#48).
const UNAVAILABLE_HTML = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>gabi.archive</title><style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#f2f2f2;color:#1a1a1a;font:16px/1.4 system-ui,sans-serif;text-align:center}</style></head><body><p>O site está fora do ar por um instante.<br>Volte em alguns segundos.</p></body></html>`;
