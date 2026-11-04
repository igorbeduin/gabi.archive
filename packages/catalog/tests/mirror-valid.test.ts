import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseArchiveManifest,
  parseColagensManifest,
  parseDatabaseIndex,
  parseDirectoryManifest,
  parseShowcaseCase,
  parseSiteConfig,
} from '../src/index';

// O mirror do git (`packages/catalog/db/`) é o fixture dos E2E e dos CLIs: todo documento dele
// passa nos schemas. Um lugar só para essa conferência (#213); o `catalogs:check` do CI confere
// também as invariantes entre documentos.

const DB = join(import.meta.dirname, '..', 'db');
const read = (name: string) => JSON.parse(readFileSync(join(DB, name), 'utf8'));

describe('mirror do banco', () => {
  it('o índice, o site e os manifestos passam nos schemas', () => {
    expect(() => parseDatabaseIndex(read('db.json'))).not.toThrow();
    expect(() => parseSiteConfig(read('site.json'))).not.toThrow();
    expect(() => parseArchiveManifest(read('archive.manifest.json'))).not.toThrow();
    expect(() => parseColagensManifest(read('colagens.manifest.json'))).not.toThrow();
    expect(() => parseDirectoryManifest(read('branding.manifest.json'))).not.toThrow();
    expect(() => parseDirectoryManifest(read('trabalhos.manifest.json'))).not.toThrow();
  });

  it('todo case da pasta e do índice passa no schema', () => {
    const files = readdirSync(join(DB, 'showcase'))
      .filter((name) => !name.startsWith('_'))
      .map((name) => `showcase/${name}`);
    const indexed = parseDatabaseIndex(read('db.json')).projects.map((project) => project.path);
    expect(files.length).toBeGreaterThan(0);
    for (const path of new Set([...files, ...indexed])) {
      expect(() => parseShowcaseCase(read(path)), path).not.toThrow();
    }
  });
});
