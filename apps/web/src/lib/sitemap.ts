/**
 * `/sitemap.xml` e `/robots.txt` do site (#547).
 *
 * O site é SSR (ADR 011) e os cases vêm do banco no R2: o sitemap sai do banco a cada requisição,
 * não do build. Funções puras, para o endpoint e os testes usarem as mesmas.
 */
import { type DatabaseIndex, type DirectoryManifest, directorySlugs } from '@gabi/catalog';
import { DEFAULT_LOCALE, LOCALES, localizePath } from './i18n';

export const SITEMAP_PATH = '/sitemap.xml';
export const ROBOTS_PATH = '/robots.txt';

/**
 * O host absoluto do sitemap e do robots: só o `site` do `astro.config.mjs` (`Astro.site`). Sem
 * ele, falha em vez de usar o host da requisição: as duas respostas têm cache público e não podem
 * guardar um host que veio de quem pediu.
 */
export function requireSite(site: URL | undefined): URL {
  if (!site) {
    throw new Error('sitemap/robots (#547): `site` não configurado no astro.config.mjs');
  }
  return site;
}

/**
 * Uma página do sitemap: o caminho sem idioma (`/about`).
 *
 * Sem `<lastmod>` por enquanto: o `db.json` grava o mesmo `updatedAt` (o `generatedAt` do
 * reindex) no `config`, em todo catálogo e em todo case, e o admin reindexa a cada save. Toda URL
 * teria a mesma data, trocada a cada save, e o Google ignora `lastmod` que não é consistentemente
 * certo. Volta quando cada documento tiver o próprio `updatedAt`.
 */
export type SitemapPage = { path: string };

/**
 * Caminhos das páginas fixas, os do menu (o teste confere). Fora daqui de propósito: o 404, o
 * `/api/rum` e tudo o que não é página.
 */
export const SITEMAP_FIXED_PATHS: readonly string[] = [
  '/',
  '/about',
  '/archive',
  '/colagens',
  '/branding',
  '/trabalhos',
  '/contato',
];

/**
 * As páginas públicas: as fixas e os cases que o índice lista **e** que estão numa listagem de
 * Directory (Branding ou Trabalhos). Quem publica um case é a listagem (ADR 005, nota do ADR 010):
 * o reindex do admin (`apps/admin/functions/api/db/reindex.ts`) já só indexa slugs listados. O
 * filtro aqui é defesa em profundidade contra um índice desatualizado. Como o reindex, compara os
 * slugs dos `items` (`directorySlugs`), não os ids da `order`: um projeto criado no admin guarda
 * `projeto-<ts>` como id (#89).
 */
export function sitemapPages(
  index: DatabaseIndex,
  branding: DirectoryManifest,
  trabalhos: DirectoryManifest
): SitemapPage[] {
  const listed = new Set([...directorySlugs(branding), ...directorySlugs(trabalhos)]);
  const cases = index.projects
    .filter((project) => listed.has(project.slug))
    .map((project) => ({ path: `/showcase/${project.slug}` }));
  return [...SITEMAP_FIXED_PATHS.map((path) => ({ path })), ...cases];
}

const XML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
};

function xmlEscape(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => XML_ESCAPES[ch] ?? ch);
}

/**
 * O XML do sitemap: uma `<url>` por página e idioma, cada uma com os alternates de todos os
 * idiomas e o `x-default` na URL sem prefixo, os mesmos do `<head>` (SeoHead, #70).
 */
export function buildSitemapXml(pages: SitemapPage[], site: URL): string {
  const absolute = (path: string) => new URL(path, site).toString();
  const urls = pages.flatMap((page) => {
    const alternates = [
      ...LOCALES.map((locale) => ({
        hreflang: locale,
        href: absolute(localizePath(page.path, locale)),
      })),
      { hreflang: 'x-default', href: absolute(localizePath(page.path, DEFAULT_LOCALE)) },
    ];
    const links = alternates.map(
      (alt) =>
        `    <xhtml:link rel="alternate" hreflang="${alt.hreflang}" href="${xmlEscape(alt.href)}"/>`
    );
    return LOCALES.map((locale) =>
      [
        '  <url>',
        `    <loc>${xmlEscape(absolute(localizePath(page.path, locale)))}</loc>`,
        ...links,
        '  </url>',
      ].join('\n')
    );
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n');
}

/**
 * O `robots.txt` do site (decisão do dono na #547): tudo liberado e o endereço do sitemap. A
 * Cloudflare continua pondo o texto do robots gerenciado dela na resposta de produção; o site não
 * mexe nessa configuração.
 */
export function buildRobotsTxt(site: URL): string {
  return ['User-agent: *', 'Allow: /', '', `Sitemap: ${new URL(SITEMAP_PATH, site)}`, ''].join(
    '\n'
  );
}
