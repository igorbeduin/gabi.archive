import { defineMiddleware } from 'astro:middleware';
import { env } from 'cloudflare:workers';
import { toLocale } from '@gabi/catalog';
import {
  bucketDbReader,
  createDb,
  DbDocumentMissingError,
  DbUnavailableError,
  httpDbReader,
} from '@gabi/catalog/fetch';

/**
 * One database reader per request (ADR 011): the R2 binding in production,
 * the public R2 URL where there is no binding (dev, E2E). Documents are
 * memoised for this request only.
 */
export const onRequest = defineMiddleware(async (context, next) => {
  // Only the `production` environment binds the bucket (wrangler.jsonc).
  const bucket = env.R2_BUCKET;
  context.locals.db = createDb(bucket ? bucketDbReader(bucket) : httpDbReader());
  // `pt` until the Astro i18n config exists (#70); then `/en/*` reads English.
  context.locals.locale = toLocale(context.currentLocale);

  try {
    return await next();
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
