import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  isLocaleFallback,
  LocalizedLinesSchema,
  LocalizedTextSchema,
  listArchiveEntries,
  localeFallbacks,
  localize,
  localizeDocument,
  normalizeLocalized,
  parseArchiveManifest,
  parseShowcaseCase,
  parseSiteConfig,
  SHOWCASE_LOCALIZED_PATHS,
  SITE_LOCALIZED_PATHS,
  setLocalized,
  toLocale,
} from '../src/index';
import { buildDatabaseIndex } from '../src/ingest/build-index';
import { localeMigrationTargets, migrateLocaleDocument } from '../src/migrate-locales';

/** #71 / ADR 013 — campos bilíngues do banco. */
const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../db');
const fixture = (path: string) => JSON.parse(readFileSync(join(DB_DIR, path), 'utf8'));

describe('localized schemas', () => {
  it('accept the legacy plain value and { pt, en? }', () => {
    expect(LocalizedTextSchema.parse('Flor')).toBe('Flor');
    expect(LocalizedTextSchema.parse({ pt: 'Flor' })).toEqual({ pt: 'Flor' });
    expect(LocalizedTextSchema.parse({ pt: 'Flor', en: 'Flower' })).toEqual({
      pt: 'Flor',
      en: 'Flower',
    });
    expect(LocalizedLinesSchema.parse({ pt: ['a', 'b'], en: ['c'] })).toEqual({
      pt: ['a', 'b'],
      en: ['c'],
    });
  });

  it('reject an object without pt or with another locale', () => {
    expect(() => LocalizedTextSchema.parse({ en: 'Flower' })).toThrow();
    expect(() => LocalizedTextSchema.parse({ pt: 'Flor', es: 'Flor' })).toThrow();
    expect(() => LocalizedTextSchema.parse({ pt: 1 })).toThrow();
  });

  it('keep min(1) on the Portuguese title of a case', () => {
    const base = fixture('showcase/langart.json');
    expect(() => parseShowcaseCase({ ...base, title: { pt: '', en: 'Langart' } })).toThrow();
  });

  it('accept an empty en on required fields (it reads as pt)', () => {
    const base = fixture('showcase/langart.json');
    const parsed = parseShowcaseCase({ ...base, title: { pt: 'Langart', en: '' } });
    expect(localize(parsed.title, 'en')).toBe('Langart');
    const site = fixture('site.json');
    expect(() =>
      parseSiteConfig({ ...site, site: { ...site.site, description: { pt: 'x', en: '' } } })
    ).not.toThrow();
  });

  it('parse every current document unchanged (nothing in R2 breaks)', () => {
    const site = fixture('site.json');
    expect(parseSiteConfig(site)).toEqual(site);
    const archive = fixture('archive.manifest.json');
    expect(parseArchiveManifest(archive).items).toEqual(archive.items);
  });
});

describe('localize', () => {
  it('reads a plain value as Portuguese in both locales', () => {
    expect(localize('Flor', 'pt')).toBe('Flor');
    expect(localize('Flor', 'en')).toBe('Flor');
  });

  it('falls back to pt when en is absent or empty', () => {
    expect(localize({ pt: 'Flor', en: 'Flower' }, 'en')).toBe('Flower');
    expect(localize({ pt: 'Flor', en: 'Flower' }, 'pt')).toBe('Flor');
    expect(localize({ pt: 'Flor' }, 'en')).toBe('Flor');
    expect(localize({ pt: 'Flor', en: '' }, 'en')).toBe('Flor');
    expect(localize({ pt: ['a'], en: [] }, 'en')).toEqual(['a']);
  });

  it('maps anything that is not a locale to pt', () => {
    expect(toLocale('en')).toBe('en');
    expect(toLocale('pt')).toBe('pt');
    expect(toLocale(undefined)).toBe('pt');
    expect(toLocale('es')).toBe('pt');
  });
});

describe('setLocalized', () => {
  it('keeps a plain value plain while only pt is edited', () => {
    expect(setLocalized('Flor', 'pt', 'Flores')).toBe('Flores');
  });

  it('keeps en when pt changes', () => {
    expect(setLocalized({ pt: 'Flor', en: 'Flower' }, 'pt', 'Flores')).toEqual({
      pt: 'Flores',
      en: 'Flower',
    });
  });

  it('adds and removes en', () => {
    expect(setLocalized('Flor', 'en', 'Flower')).toEqual({ pt: 'Flor', en: 'Flower' });
    expect(setLocalized({ pt: 'Flor', en: 'Flower' }, 'en', '')).toEqual({ pt: 'Flor' });
    expect(setLocalized('Flor', 'en', '')).toBe('Flor');
  });
});

describe('localizeDocument', () => {
  const site = parseSiteConfig({
    ...fixture('site.json'),
    site: {
      ...fixture('site.json').site,
      description: { pt: 'Portfólio', en: 'Portfolio' },
    },
    about: {
      ...fixture('site.json').about,
      manifesto: [{ kind: 'paragraph', lines: { pt: ['Meu trabalho'], en: ['My work'] } }],
      footer: { location: { pt: 'Brasília, Brasil', en: 'Brasília, Brazil' }, role: 'Designer' },
    },
  });

  it('resolves every bilingual field to the requested locale', () => {
    const en = localizeDocument(site, 'en');
    expect(en.site.description).toBe('Portfolio');
    expect(en.about.manifesto[0].lines).toEqual(['My work']);
    expect(en.about.footer).toEqual({ location: 'Brasília, Brazil', role: 'Designer' });

    const pt = localizeDocument(site, 'pt');
    expect(pt.site.description).toBe('Portfólio');
    expect(pt.about.manifesto[0].lines).toEqual(['Meu trabalho']);
  });

  it('leaves other values alone', () => {
    const en = localizeDocument(site, 'en');
    expect(en.site.name).toBe('gabi.archive');
    expect(en.about.trajectory).toEqual(site.about.trajectory);
  });

  it('reads the Acervo tooltips per locale', () => {
    const manifest = fixture('archive.manifest.json');
    const id = manifest.order[0];
    manifest.items[id].title = { pt: 'Cavalo', en: 'Horse' };
    const parsed = parseArchiveManifest(manifest);
    expect(listArchiveEntries(parsed, 'https://m.test', 'en')[0].title).toBe('Horse');
    expect(listArchiveEntries(parsed, 'https://m.test')[0].title).toBe('Cavalo');
  });
});

describe('locale migration', () => {
  it('turns every translatable plain value into { pt }', () => {
    const { document, converted } = normalizeLocalized(fixture('site.json'), SITE_LOCALIZED_PATHS);
    expect(converted).toBeGreaterThan(0);
    expect(document.site.description).toEqual({ pt: fixture('site.json').site.description });
    expect(document.about.manifesto[0].lines).toEqual({
      pt: fixture('site.json').about.manifesto[0].lines,
    });
    // `role: null` is "no role", not a value to translate
    expect(document.about.trajectory[1].role).toBeNull();
    expect(document.site.name).toBe('gabi.archive');
    expect(localizeDocument(parseSiteConfig(document), 'pt')).toEqual(
      parseSiteConfig(fixture('site.json'))
    );
  });

  it('is idempotent and keeps what is already translated', () => {
    const langart = fixture('showcase/langart.json');
    langart.title = { pt: 'Langart', en: 'Langart EN' };
    const target = { path: 'showcase/langart.json', kind: 'showcase' as const };
    const first = migrateLocaleDocument(target, langart);
    expect(first.converted).toBe(1); // description (o alt não é mais traduzível, #384)
    expect((first.data as { title: unknown }).title).toEqual({ pt: 'Langart', en: 'Langart EN' });
    expect(migrateLocaleDocument(target, first.data).converted).toBe(0);
  });

  it('skips an absent optional field', () => {
    const { description: _drop, ...langart } = fixture('showcase/langart.json');
    const result = migrateLocaleDocument({ path: 'x', kind: 'showcase' }, langart);
    expect(result.data).not.toHaveProperty('description');
  });

  it('migrates every fixture document into something the schemas accept', () => {
    const index = fixture('db.json');
    for (const target of localeMigrationTargets(index)) {
      const result = migrateLocaleDocument(target, fixture(target.path));
      expect(result.converted, target.path).toBeGreaterThan(0);
    }
  });

  it('refuses a document that is already invalid', () => {
    expect(() =>
      migrateLocaleDocument({ path: 'site.json', kind: 'site' }, { version: 1 })
    ).toThrow(/site\.json: invalid before migration/);
  });

  it('keeps the index title Portuguese', () => {
    const langart = parseShowcaseCase({
      ...fixture('showcase/langart.json'),
      title: { pt: 'Langart PT', en: 'Langart EN' },
    });
    const index = buildDatabaseIndex({
      archive: parseArchiveManifest(fixture('archive.manifest.json')),
      branding: fixture('branding.manifest.json'),
      trabalhos: fixture('trabalhos.manifest.json'),
      colagens: fixture('colagens.manifest.json'),
      cases: [langart],
      generatedAt: '2026-10-21T00:00:00Z',
    });
    expect(index.projects[0].title).toBe('Langart PT');
  });
});

/** #758 — na página EN, o texto que cai no PT é marcado com `lang="pt-BR"`; o conteúdo não muda. */
describe('isLocaleFallback', () => {
  it('is true when en is absent or empty, or the value is the legacy plain one', () => {
    expect(isLocaleFallback({ pt: 'Flor' }, 'en')).toBe(true);
    expect(isLocaleFallback({ pt: 'Flor', en: '' }, 'en')).toBe(true);
    expect(isLocaleFallback({ pt: ['a'], en: [] }, 'en')).toBe(true);
    expect(isLocaleFallback('Flor', 'en')).toBe(true);
    expect(isLocaleFallback(['a', 'b'], 'en')).toBe(true);
  });

  it('is false for a translated value, in pt, and for an empty value', () => {
    expect(isLocaleFallback({ pt: 'Flor', en: 'Flower' }, 'en')).toBe(false);
    expect(isLocaleFallback({ pt: 'Flor' }, 'pt')).toBe(false);
    expect(isLocaleFallback('Flor', 'pt')).toBe(false);
    expect(isLocaleFallback('', 'en')).toBe(false);
    expect(isLocaleFallback({ pt: '', en: '' }, 'en')).toBe(false);
    expect(isLocaleFallback(undefined, 'en')).toBe(false);
    expect(isLocaleFallback(null, 'en')).toBe(false);
  });
});

describe('localeFallbacks', () => {
  const showcase = parseShowcaseCase({
    title: 'Langart',
    slug: 'langart',
    category: 'branding',
    description: { pt: 'Descrição', en: 'Description' },
    media: [
      { type: 'image', src: 'showcase/langart-01.jpg' },
      { type: 'text', text: { pt: 'Texto', en: 'Text' } },
      { type: 'text', title: { pt: 'FICHA TÉCNICA', en: 'CREDITS' }, text: { pt: 'Direção' } },
      { type: 'text', text: 'Texto antigo' },
    ],
  });

  it('lists the fields shown in Portuguese, with the real index of each list item', () => {
    expect([...localeFallbacks(showcase, 'en', SHOWCASE_LOCALIZED_PATHS)].sort()).toEqual([
      'media.2.text',
      'media.3.text',
      'title',
    ]);
  });

  it('is empty in pt and does not change the content localizeDocument shows', () => {
    expect(localeFallbacks(showcase, 'pt', SHOWCASE_LOCALIZED_PATHS).size).toBe(0);
    const before = JSON.stringify(localizeDocument(showcase, 'en'));
    localeFallbacks(showcase, 'en', SHOWCASE_LOCALIZED_PATHS);
    expect(JSON.stringify(localizeDocument(showcase, 'en'))).toBe(before);
  });

  it('walks lists, records and optional fields of site.json', () => {
    const site = parseSiteConfig(fixture('site.json'));
    const fallbacks = localeFallbacks(
      {
        ...site,
        about: {
          ...site.about,
          manifesto: [{ kind: 'paragraph', lines: { pt: ['Linha'], en: ['Line'] } }],
          clients: [{ pt: 'Cliente', en: 'Client' }, 'Outro cliente'],
          trajectory: [{ title: 'FSB', period: { pt: '2021-agora', en: '2021-now' }, role: null }],
        },
      },
      'en',
      SITE_LOCALIZED_PATHS
    );
    expect(fallbacks.has('about.manifesto.0.lines')).toBe(false);
    expect(fallbacks.has('about.clients.0')).toBe(false);
    expect(fallbacks.has('about.clients.1')).toBe(true);
    expect(fallbacks.has('about.trajectory.0.title')).toBe(true);
    expect(fallbacks.has('about.trajectory.0.period')).toBe(false);
    expect(fallbacks.has('about.trajectory.0.role')).toBe(false);
  });

  it('marks the archive entries whose title or description falls back', () => {
    const archive = parseArchiveManifest({
      version: 1,
      catalog: 'archive',
      order: ['a', 'b'],
      items: {
        a: { id: 'a', key: 'archive/a', title: 'Cartaz', date: '2026', width: 1, height: 1 },
        b: {
          id: 'b',
          key: 'archive/b',
          title: { pt: 'Flor', en: 'Flower' },
          description: { pt: 'Uma flor.' },
          date: '2026',
          width: 1,
          height: 1,
        },
      },
    });
    const [a, b] = listArchiveEntries(archive, 'https://m.test', 'en');
    expect([a.titleFallback, a.descriptionFallback]).toEqual([true, false]);
    expect([b.titleFallback, b.descriptionFallback]).toEqual([false, true]);
    const pt = listArchiveEntries(archive, 'https://m.test', 'pt');
    expect(pt.every((entry) => !entry.titleFallback && !entry.descriptionFallback)).toBe(true);
  });
});
