import type { APIRoute } from 'astro';
import { buildSitemapXml, requireSite, sitemapPages } from '../lib/sitemap';

/**
 * Sitemap do site (#547), lido do banco a cada requisição (ADR 011): os cases mudam pelo admin,
 * sem build. O host é o de `Astro.site`, a origem anunciada (`PUBLIC_CANONICAL_ORIGIN`, #653).
 */
export const GET: APIRoute = async ({ locals, site }) => {
  const host = requireSite(site);
  const [index, branding, trabalhos] = await Promise.all([
    locals.db.index(),
    locals.db.catalog('branding'),
    locals.db.catalog('trabalhos'),
  ]);
  const xml = buildSitemapXml(sitemapPages(index, branding, trabalhos), host);
  return new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
};
