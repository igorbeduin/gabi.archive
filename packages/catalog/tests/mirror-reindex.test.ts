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
let reindexMirror: typeof import('../scripts/lib/mirror.ts')['reindexMirror'];

// O 1º import do mirror.ts (transformar o módulo e as dependências) chega a ~2 s
// numa máquina folgada e passava dos 5 s do teste com ela carregada (#421).
// Ele fica aqui, uma vez, sob o limite do hook (10 s) e não no corpo dos casos.
beforeAll(async () => {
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
  ({ reindexMirror } = await import('../scripts/lib/mirror.ts'));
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
    const index = await reindexMirror('test');
    const slugs = index.projects.map((project) => project.slug);

    expect(slugs).not.toContain('caso-orfao');
    expect(slugs).toContain('langart');

    const written = JSON.parse(readFileSync(path.join(work, 'db.json'), 'utf8'));
    expect(written.projects.map((project: { slug: string }) => project.slug)).toEqual(slugs);
    // O fixture não tem music.manifest.json: sem playlist, sem entrada.
    expect(index.catalogs.music).toBeUndefined();
  });

  it('indexa o catálogo music quando o mirror tem a playlist, como o reindex do admin (#155)', async () => {
    const musicPath = path.join(work, 'music.manifest.json');
    writeFileSync(
      musicPath,
      JSON.stringify({
        version: 1,
        catalog: 'music',
        order: ['happy-lullaby'],
        items: {
          'happy-lullaby': {
            id: 'happy-lullaby',
            key: 'music/happy-lullaby-abc.mp3',
            title: 'Happy Lullaby',
            ext: 'mp3',
          },
        },
      })
    );
    try {
      const index = await reindexMirror('test');

      expect(index.catalogs.music).toMatchObject({ path: 'music.manifest.json', count: 1 });
      const written = JSON.parse(readFileSync(path.join(work, 'db.json'), 'utf8'));
      expect(written.catalogs.music).toMatchObject({ path: 'music.manifest.json', count: 1 });
    } finally {
      // O mirror temporário é compartilhado: o outro teste espera um mirror sem playlist.
      rmSync(musicPath, { force: true });
    }
  });

  it('falha com o slug quando um projeto listado não tem case (#212)', async () => {
    const file = path.join(work, 'showcase', 'langart.json');
    const kept = readFileSync(file, 'utf8');
    rmSync(file);
    try {
      const before = readFileSync(path.join(work, 'db.json'), 'utf8');
      await expect(reindexMirror('test')).rejects.toThrow(
        'projeto listado sem case no mirror: langart'
      );
      expect(readFileSync(path.join(work, 'db.json'), 'utf8')).toBe(before);
    } finally {
      writeFileSync(file, kept);
    }
  });
});
