import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type DirectoryManifest, parseDatabaseIndex, parseDirectoryManifest } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import { localeRedirect } from '../../src/lib/i18n';
import { NAV_DRAWER_HREFS } from '../../src/lib/nav-current';
import {
  buildRobotsTxt,
  buildSitemapXml,
  ROBOTS_PATH,
  requireSite,
  SITEMAP_FIXED_PATHS,
  SITEMAP_PATH,
  sitemapPages,
} from '../../src/lib/sitemap';

// Gerador do sitemap e do robots.txt (#547), com o banco do fixture (packages/catalog/db).
const DB_DIR = join(import.meta.dirname, '../../../../packages/catalog/db');
const readDb = (name: string): unknown => JSON.parse(readFileSync(join(DB_DIR, name), 'utf8'));

const index = parseDatabaseIndex(readDb('db.json'));
const branding = parseDirectoryManifest(readDb('branding.manifest.json'));
const trabalhos = parseDirectoryManifest(readDb('trabalhos.manifest.json'));
const SITE = new URL('https://gabi.archive');

/** A listagem sem um slug: o case sai do ar sem sair do índice. */
function without(manifest: DirectoryManifest, slug: string): DirectoryManifest {
  const items = Object.fromEntries(
    Object.entries(manifest.items).filter(([, item]) => item.slug !== slug)
  );
  return { ...manifest, items, order: manifest.order.filter((id) => id in items) };
}

function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  return doc;
}

const XHTML = 'http://www.w3.org/1999/xhtml';

describe('sitemapPages', () => {
  it('lista as páginas fixas e todo case publicado do banco', () => {
    const paths = sitemapPages(index, branding, trabalhos).map((page) => page.path);
    expect(paths).toEqual([
      ...SITEMAP_FIXED_PATHS,
      ...index.projects.map((project) => `/showcase/${project.slug}`),
    ]);
    expect(paths).toContain('/showcase/leticia-piercer');
    expect(paths).toContain('/showcase/a-leste');
  });

  it('as páginas fixas são as do menu, sem o 404, a API nem nada fora dele', () => {
    expect([...SITEMAP_FIXED_PATHS].sort()).toEqual([...NAV_DRAWER_HREFS].sort());
  });

  it('case fora das listagens de Branding e Trabalhos não entra, mesmo no índice', () => {
    const paths = sitemapPages(index, without(branding, 'langart'), trabalhos).map((p) => p.path);
    expect(paths).not.toContain('/showcase/langart');
    expect(paths).toContain('/showcase/leticia-piercer');
  });

  it('a listagem vale pelo slug dos items, não pelo id da order (projeto criado no admin, #89)', () => {
    const { langart, ...rest } = branding.items;
    if (!langart) {
      throw new Error('fixture sem o langart no branding');
    }
    const renamed: DirectoryManifest = {
      ...branding,
      order: branding.order.map((id) => (id === 'langart' ? 'projeto-1700000000000' : id)),
      items: { ...rest, 'projeto-1700000000000': { ...langart, id: 'projeto-1700000000000' } },
    };
    const paths = sitemapPages(index, renamed, trabalhos).map((p) => p.path);
    expect(paths).toContain('/showcase/langart');
  });
});

describe('buildSitemapXml', () => {
  const xml = buildSitemapXml(sitemapPages(index, branding, trabalhos), SITE);
  const doc = parseXml(xml);
  const urls = [...doc.getElementsByTagName('url')];
  const locs = urls.map((url) => url.getElementsByTagName('loc')[0]?.textContent);

  it('é um urlset do sitemaps.org com o namespace do xhtml:link', () => {
    expect(doc.documentElement.localName).toBe('urlset');
    expect(doc.documentElement.namespaceURI).toBe('http://www.sitemaps.org/schemas/sitemap/0.9');
    expect(xml).toContain(`xmlns:xhtml="${XHTML}"`);
  });

  it('cada página aparece em PT e em EN, com o host de Astro.site', () => {
    expect(locs).toContain('https://gabi.archive/');
    expect(locs).toContain('https://gabi.archive/en');
    expect(locs).toContain('https://gabi.archive/showcase/leticia-piercer');
    expect(locs).toContain('https://gabi.archive/en/showcase/leticia-piercer');
    expect(urls).toHaveLength(sitemapPages(index, branding, trabalhos).length * 2);
    expect(locs.every((loc) => loc?.startsWith('https://gabi.archive/'))).toBe(true);
  });

  it('cada URL traz os alternates pt, en e x-default, iguais aos do <head>', () => {
    const entry = urls.find(
      (url) => url.getElementsByTagName('loc')[0]?.textContent === 'https://gabi.archive/en/about'
    );
    const links = [...(entry?.getElementsByTagNameNS(XHTML, 'link') ?? [])].map((link) => [
      link.getAttribute('rel'),
      link.getAttribute('hreflang'),
      link.getAttribute('href'),
    ]);
    expect(links).toEqual([
      ['alternate', 'pt', 'https://gabi.archive/about'],
      ['alternate', 'en', 'https://gabi.archive/en/about'],
      ['alternate', 'x-default', 'https://gabi.archive/about'],
    ]);
  });

  it('sem admin, debug, 404 nem API', () => {
    expect(xml).not.toMatch(/admin|debug|\/404\b|\/api\//);
  });

  it('sem <lastmod>: o índice dá a mesma data a tudo, a cada save (#547)', () => {
    expect(xml).not.toContain('<lastmod>');
  });

  it('escapa o que o XML não aceita cru', () => {
    const out = buildSitemapXml([{ path: '/a&b' }], SITE);
    parseXml(out);
    expect(out).toContain('https://gabi.archive/a&amp;b');
  });
});

describe('buildRobotsTxt', () => {
  it('sem `site` no astro.config.mjs, falha em vez de usar o host da requisição', () => {
    expect(() => requireSite(undefined)).toThrow(/site/);
    expect(requireSite(SITE)).toBe(SITE);
  });

  it('libera tudo e aponta o sitemap no host de Astro.site', () => {
    expect(buildRobotsTxt(SITE)).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://gabi.archive/sitemap.xml\n'
    );
  });

  it('sitemap e robots não são redirecionados para /en (não têm idioma)', () => {
    for (const pathname of [SITEMAP_PATH, ROBOTS_PATH]) {
      expect(localeRedirect({ pathname, acceptLanguage: 'en-US' })).toBeNull();
      expect(localeRedirect({ pathname, cookie: 'en' })).toBeNull();
    }
  });
});
