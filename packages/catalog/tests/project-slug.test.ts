import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isProjectSlug,
  parseDatabaseIndex,
  parseDirectoryManifest,
  parseShowcaseCase,
} from '../src/index';

// O slug de projeto no índice e no case segue a regra do admin e do ingest (#205).

const DB = join(import.meta.dirname, '..', 'db');
const read = (name: string) => JSON.parse(readFileSync(join(DB, name), 'utf8'));
const BAD_SLUGS = ['a/b', '../a', 'a.b', 'a?b', 'A', 'a_b', 'a b', '-a', 'a-', 'a--b', ''];

describe('slug de projeto (#205)', () => {
  it('isProjectSlug aceita os slugs do admin e do ingest e recusa o resto', () => {
    for (const slug of ['a-leste', 'estudio-aurora', 'projeto-mh0x1k', 'djs-gostosas', 'x1']) {
      expect(isProjectSlug(slug), slug).toBe(true);
    }
    for (const slug of BAD_SLUGS) {
      expect(isProjectSlug(slug), slug).toBe(false);
    }
  });

  it('o índice e o case recusam slug fora da regra', () => {
    const index = read('db.json');
    const showcase = read(index.projects[0].path);
    for (const slug of BAD_SLUGS) {
      expect(
        () => parseDatabaseIndex({ ...index, projects: [{ ...index.projects[0], slug }] }),
        slug
      ).toThrow(/slug de projeto inválido/);
      expect(() => parseShowcaseCase({ ...showcase, slug }), slug).toThrow(
        /slug de projeto inválido/
      );
      const branding = read('branding.manifest.json');
      const [id] = branding.order;
      expect(
        () =>
          parseDirectoryManifest({
            ...branding,
            items: { ...branding.items, [id]: { ...branding.items[id], slug } },
          }),
        slug
      ).toThrow(/slug de projeto inválido/);
    }
  });

  it('os dados do mirror continuam válidos', () => {
    const index = read('db.json');
    expect(() => parseDatabaseIndex(index)).not.toThrow();
    for (const project of index.projects) {
      expect(() => parseShowcaseCase(read(project.path)), project.slug).not.toThrow();
    }
  });
});
