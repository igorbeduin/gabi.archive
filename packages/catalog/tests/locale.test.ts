import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  LocalizedLinesSchema,
  LocalizedTextSchema,
  listArchiveEntries,
  localize,
  localizeDocument,
  normalizeLocalized,
  parseArchiveManifest,
  parseShowcaseCase,
  parseSiteConfig,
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

  it('reads the Acervo tooltips and alts per locale', () => {
    const manifest = fixture('archive.manifest.json');
    const id = manifest.order[0];
    manifest.items[id].title = { pt: 'Cavalo', en: 'Horse' };
    const parsed = parseArchiveManifest(manifest);
    expect(listArchiveEntries(parsed, 'https://m.test', 'en')[0].title).toBe('Horse');
    expect(listArchiveEntries(parsed, 'https://m.test')[0].title).toBe('Cavalo');
    expect(listArchiveEntries(parsed, 'https://m.test', 'en')[0].alt).toBe(manifest.items[id].alt);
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
    expect(first.converted).toBe(2); // description + media[0].alt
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
