import { spawn } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * #46 — roda o `db:ingest` de verdade contra um "R2" HTTP local: o estado
 * anterior e o db.json vêm do bucket (não do mirror), e o replace que tiraria
 * Cases do ar só publica com --allow-remove.
 */
const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

/** Documentos do "R2": a fixture + um case que só existe no bucket. */
function bucketDocuments(): Map<string, unknown> {
  const docs = new Map<string, unknown>();
  const read = (rel: string) => JSON.parse(readFileSync(path.join(FIXTURE_DB, rel), 'utf8'));
  for (const name of ['branding', 'trabalhos', 'archive', 'colagens']) {
    docs.set(`${name}.manifest.json`, read(`${name}.manifest.json`));
  }
  docs.set('db.json', read('db.json'));
  const trabalhos = docs.get('trabalhos.manifest.json') as {
    order: string[];
    items: Record<string, unknown>;
  };
  trabalhos.order.push('so-no-r2');
  trabalhos.items['so-no-r2'] = {
    id: 'so-no-r2',
    slug: 'so-no-r2',
    title: 'Salvo pelo admin',
    category: 'trabalhos',
    hover: { key: 'hover/so-no-r2.jpg' },
  };
  docs.set('showcase/so-no-r2.json', {
    title: 'Salvo pelo admin',
    slug: 'so-no-r2',
    category: 'trabalhos',
    media: [],
  });
  // Título e descrição editados no admin para um Case que tem pasta (#91).
  docs.set('showcase/langart.json', {
    title: { pt: 'Langart do admin', en: 'Langart (admin)' },
    slug: 'langart',
    category: 'branding',
    description: 'Descrição do admin',
    media: [],
  });
  return docs;
}

/** Conteúdo de cada arquivo de uma pasta, por caminho relativo. */
function snapshot(dir: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const full = path.join(entry.parentPath, entry.name);
      files.set(path.relative(dir, full), readFileSync(full, 'utf8'));
    }
  }
  return files;
}

let server: Server;
let baseUrl = '';
let work = '';
let projetos = '';
let archiveDir = '';
let mirror = '';

beforeAll(async () => {
  const docs = bucketDocuments();
  server = createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? '').replace(/^\/catalogs\//, ''));
    const doc = docs.get(rel);
    res.writeHead(doc ? 200 : 404, { 'content-type': 'application/json' });
    res.end(doc ? JSON.stringify(doc) : '{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/catalogs`;

  work = mkdtempSync(path.join(tmpdir(), 'gabi-ingest-'));
  projetos = path.join(work, 'projetos');
  mkdirSync(path.join(projetos, 'Langart'), { recursive: true });
  writeFileSync(path.join(projetos, 'Langart', 'capa.png'), TINY_PNG);
  archiveDir = path.join(work, 'archive');
  mkdirSync(archiveDir, { recursive: true });
  writeFileSync(path.join(archiveDir, 'flor.png'), TINY_PNG);
  // Mirror local velho: não conhece "so-no-r2".
  mirror = path.join(work, 'db');
  cpSync(FIXTURE_DB, mirror, { recursive: true });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(work, { recursive: true, force: true });
});

function run(
  args: string[],
  env: Record<string, string | undefined> = {}
): Promise<{ status: number | null; out: string }> {
  return new Promise((resolve) => {
    const childEnv: Record<string, string | undefined> = {
      ...process.env,
      PUBLIC_MEDIA_MANIFEST_BASE: baseUrl,
      GABI_DB_DIR: mirror,
      ...env,
    };
    for (const [key, value] of Object.entries(childEnv)) {
      if (value === undefined) {
        delete childEnv[key];
      }
    }
    const child = spawn(
      process.execPath,
      ['--experimental-strip-types', 'scripts/ingest.ts', ...args],
      { cwd: PACKAGE_DIR, env: childEnv }
    );
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    child.on('close', (status) => resolve({ status, out }));
  });
}

function ingest(...extra: string[]) {
  return run(['--only=projetos', `--projetos=${projetos}`, ...extra]);
}

/**
 * Cada teste faz `spawn` do CLI (uma inicialização do Node + leitura do "R2"),
 * o que sob carga passa dos 5 s padrão do Vitest (#113).
 */
const CLI_TIMEOUT = 30_000;

describe('db:ingest (#46)', { timeout: CLI_TIMEOUT }, () => {
  it('reads the previous state from R2, not from the mirror', async () => {
    const { status, out } = await ingest('--mode=merge', '--dry-run');
    expect(status, out).toBe(0);
    expect(out).toContain(`estado anterior: R2 (${baseUrl})`);
    // Merge mantém o que o R2 lista, inclusive o case que o mirror não conhece.
    expect(out).toContain('projetos: 3 em branding, 4 em trabalhos');
  });

  it('lists the Cases a replace would take down', async () => {
    const { status, out } = await ingest('--dry-run');
    expect(status, out).toBe(0);
    expect(out).toContain(
      'Cases que saem do ar (6): a-leste, catarine-camargo, djs-gostosas, fylhas-do-dragao, leticia-piercer, so-no-r2'
    );
  });

  it('refuses to push that replace without --allow-remove', async () => {
    const { status, out } = await ingest('--push', '--dry-run');
    expect(status).toBe(1);
    expect(out).toContain('--allow-remove');
  });

  it('publishes a replace with --allow-remove without tripping the guard', async () => {
    const { status, out } = await ingest('--push', '--allow-remove', '--dry-run');
    expect(status, out).toBe(0);
  });

  it('publishes a merge without tripping the guard', async () => {
    const { status, out } = await ingest('--mode=merge', '--push', '--dry-run');
    expect(status, out).toBe(0);
  });

  it('refuses --offline with --push', async () => {
    const { status, out } = await ingest('--offline', '--push', '--dry-run');
    expect(status).toBe(1);
    expect(out).toContain('--offline');
  });

  it('refuses a wrong base URL instead of treating the bucket as empty', async () => {
    const { status, out } = await run(['--only=projetos', `--projetos=${projetos}`, '--dry-run'], {
      PUBLIC_MEDIA_MANIFEST_BASE: `${baseUrl}/errado`,
    });
    expect(status).toBe(1);
    expect(out).toContain('db.json');
  });

  it('refuses --bucket without the matching manifest base', async () => {
    const { status, out } = await run(
      ['--only=projetos', `--projetos=${projetos}`, '--bucket=outro', '--dry-run'],
      { PUBLIC_MEDIA_MANIFEST_BASE: undefined }
    );
    expect(status).toBe(1);
    expect(out).toContain('--bucket exige PUBLIC_MEDIA_MANIFEST_BASE');
  });

  it('builds db.json from R2 even when ingesting only the Acervo', async () => {
    const { status, out } = await run(['--only=archive', `--archive=${archiveDir}`]);
    expect(status, out).toBe(0);
    const index = JSON.parse(readFileSync(path.join(mirror, 'db.json'), 'utf8'));
    // O case salvo só pelo admin continua no índice publicado.
    expect(index.projects.map((project: { slug: string }) => project.slug)).toContain('so-no-r2');
    expect(index.catalogs.trabalhos.count).toBe(4);
    expect(index.catalogs.archive.count).toBe(1);
  });

  it('keeps the title and description saved in the admin for a folder still present (#91)', async () => {
    const { status, out } = await ingest();
    expect(status, out).toBe(0);
    const langart = JSON.parse(readFileSync(path.join(mirror, 'showcase/langart.json'), 'utf8'));
    expect(langart.title).toEqual({ pt: 'Langart do admin', en: 'Langart (admin)' });
    expect(langart.description).toBe('Descrição do admin');
  });

  it('lists the Acervo items a replace takes down and refuses to push them (#91)', async () => {
    const listed = await run(['--only=archive', `--archive=${archiveDir}`, '--dry-run']);
    expect(listed.status, listed.out).toBe(0);
    expect(listed.out).toContain('peças do Acervo que saem do ar (49)');

    const refused = await run(['--only=archive', `--archive=${archiveDir}`, '--push', '--dry-run']);
    expect(refused.status).toBe(1);
    expect(refused.out).toContain('--allow-remove');

    const allowed = await run([
      '--only=archive',
      `--archive=${archiveDir}`,
      '--push',
      '--allow-remove',
      '--dry-run',
    ]);
    expect(allowed.status, allowed.out).toBe(0);
  });

  it('leaves the versioned fixture alone without --offline or GABI_DB_DIR (#91)', async () => {
    const before = snapshot(FIXTURE_DB);
    try {
      const { status, out } = await run(['--only=archive', `--archive=${archiveDir}`], {
        GABI_DB_DIR: undefined,
      });
      expect(status, out).toBe(0);
      expect(out).toContain('Mirror local intocado');
      expect(snapshot(FIXTURE_DB)).toEqual(before);
    } finally {
      // Sem a correção o CLI reescreve a fixture: devolve o que estava lá.
      const after = snapshot(FIXTURE_DB);
      for (const rel of after.keys()) {
        if (!before.has(rel)) {
          rmSync(path.join(FIXTURE_DB, rel));
        }
      }
      for (const [rel, content] of before) {
        if (after.get(rel) !== content) {
          writeFileSync(path.join(FIXTURE_DB, rel), content);
        }
      }
    }
  });
});
