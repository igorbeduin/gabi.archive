import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * `db:reindex` reconstrói o `db.json` a partir do mirror. Como o reindex do
 * admin, só indexa os cases listados em Branding/Trabalhos: um case deixado
 * para trás por uma remoção não pode virar página pública (#140).
 */
const FIXTURE_DB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../db');

let work = '';
let previousDbDir: string | undefined;

beforeAll(() => {
  work = mkdtempSync(path.join(tmpdir(), 'gabi-reindex-'));
  cpSync(FIXTURE_DB, work, { recursive: true });
  const orphan = JSON.parse(readFileSync(path.join(work, 'showcase/langart.json'), 'utf8'));
  writeFileSync(
    path.join(work, 'showcase/caso-orfao.json'),
    JSON.stringify({ ...orphan, slug: 'caso-orfao' })
  );
  previousDbDir = process.env.GABI_DB_DIR;
  // MIRROR_DIR é lido ao importar o módulo: o import vem depois do env.
  process.env.GABI_DB_DIR = work;
});

afterAll(() => {
  if (previousDbDir === undefined) {
    delete process.env.GABI_DB_DIR;
  } else {
    process.env.GABI_DB_DIR = previousDbDir;
  }
  rmSync(work, { recursive: true, force: true });
});

describe('reindexMirror', () => {
  it('indexa só os cases listados num Directory', async () => {
    const { reindexMirror } = await import('../scripts/lib/mirror.ts');
    const index = await reindexMirror('test');
    const slugs = index.projects.map((project) => project.slug);

    expect(slugs).not.toContain('caso-orfao');
    expect(slugs).toContain('langart');

    const written = JSON.parse(readFileSync(path.join(work, 'db.json'), 'utf8'));
    expect(written.projects.map((project: { slug: string }) => project.slug)).toEqual(slugs);
  });
});
