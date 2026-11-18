import { spawn } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

/**
 * #476: o fixture dos testes (`packages/catalog/db/`) não é espelho do R2. Ele tem texto inventado
 * em cases reais (`showcase/fylhas-do-dragao.json`, #370; `showcase/a-leste.json`, #348), e
 * nenhum documento dele pode ir ao R2 por script nenhum. Os CLIs que gravam no R2 a partir de
 * arquivos locais (`db:push`, `db:reindex -- --push`) leem só a cópia do R2 que o `db:pull` baixou,
 * e o `db:pull` nunca grava no fixture.
 *
 * Sem rede e sem a conta: os dois transportes de `scripts/lib/r2.ts` são trocados por falsos que
 * só registram a chamada (como em `remote-write-flag.test.ts`), e o "R2" público é um servidor
 * HTTP local.
 */
const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');
const FAKE_FETCH = path.join(PACKAGE_DIR, 'tests', 'fixtures', 'fake-r2-fetch.mjs');
const BUCKET = 'bucket-de-teste';
const CLI_TIMEOUT = 30_000;
const FYLHAS = 'showcase/fylhas-do-dragao.json';
const A_LESTE = 'showcase/a-leste.json';
const LANGART = 'showcase/langart.json';
const COLAGENS = 'colagens.manifest.json';
/** A origem que um `db:pull` de verdade grava na marca: o R2, por https. */
const R2_SOURCE = 'https://r2.exemplo.test/catalogs';
/** O "R2" responde este documento com JSON quebrado. */
const BROKEN = Symbol('json-quebrado');
const REPO_ROOT = path.resolve(PACKAGE_DIR, '..', '..');

const fixtureText = (rel: string) => readFileSync(path.join(FIXTURE_DB, rel), 'utf8');
const fixtureJson = (rel: string) => JSON.parse(fixtureText(rel));

/** Todo documento do fixture, relativo a `catalogs/`. */
function fixtureDocuments(): string[] {
  const top = readdirSync(FIXTURE_DB).filter((file) => file.endsWith('.json'));
  const cases = readdirSync(path.join(FIXTURE_DB, 'showcase'))
    .filter((file) => file.endsWith('.json'))
    .map((file) => `showcase/${file}`);
  return [...top, ...cases].sort();
}

/** O conteúdo do fixture versionado, para provar que nenhum CLI o reescreve. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rel of fixtureDocuments()) {
    const file = path.join(dir, rel);
    out[rel] = existsSync(file) ? readFileSync(file, 'utf8') : '<ausente>';
  }
  return out;
}

/** O "R2": o case real de Fylhas (sem o texto de fixture) e sem A Leste no índice. */
const r2Docs = new Map<string, unknown>();
const R2_FYLHAS = {
  ...fixtureJson(FYLHAS),
  description: 'Texto real da Gabi, salvo pelo admin.',
  media: fixtureJson(FYLHAS).media.filter((item: { type: string }) => item.type !== 'text'),
};

let server: Server;
let baseUrl = '';
let work = '';
let fakeBin = '';
let log = '';
/** Cópia temporária do fixture: o `GABI_DB_DIR` de cada caso. */
let mirror = '';
/** A cópia do R2 de cada caso (`GABI_R2_COPY_DIR`). */
let copy = '';

beforeAll(async () => {
  for (const rel of fixtureDocuments()) {
    r2Docs.set(rel, fixtureJson(rel));
  }
  const index = fixtureJson('db.json');
  r2Docs.set('db.json', {
    ...index,
    projects: index.projects.filter((project: { slug: string }) => project.slug !== 'a-leste'),
  });
  r2Docs.delete(A_LESTE);
  r2Docs.set(FYLHAS, R2_FYLHAS);

  server = createServer((req, res) => {
    const rel = decodeURIComponent((req.url ?? '').replace(/^\/catalogs\//, ''));
    const doc = r2Docs.get(rel);
    res.writeHead(doc ? 200 : 404, { 'content-type': 'application/json' });
    res.end(doc === BROKEN ? '{"title": "Langart",' : doc ? JSON.stringify(doc) : '{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/catalogs`;

  work = mkdtempSync(path.join(tmpdir(), 'gabi-fixture-never-pushed-'));
  fakeBin = path.join(work, 'bin');
  mkdirSync(fakeBin);
  const npx = path.join(fakeBin, 'npx');
  writeFileSync(npx, '#!/bin/sh\necho "wrangler-cli $*" >> "$FAKE_R2_LOG"\n');
  chmodSync(npx, 0o755);
  log = path.join(work, 'r2-calls.log');
});

beforeEach(() => {
  rmSync(log, { force: true });
  mirror = path.join(work, 'db');
  rmSync(mirror, { recursive: true, force: true });
  cpSync(FIXTURE_DB, mirror, { recursive: true });
  copy = path.join(work, 'r2-copy');
  rmSync(copy, { recursive: true, force: true });
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(work, { recursive: true, force: true });
});

type Transport = 'wrangler' | 'rest';

function run(
  script: string,
  args: string[],
  options: { transport?: Transport; copyDir?: string } = {}
): Promise<{ status: number | null; out: string; calls: string[] }> {
  const childEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    const drop =
      /^(CLOUDFLARE_|CF_)/.test(key) ||
      key === 'R2_BUCKET_NAME' ||
      key === 'GABI_DB_DIR' ||
      key === 'GABI_R2_COPY_DIR';
    if (value !== undefined && !drop) {
      childEnv[key] = value;
    }
  }
  Object.assign(childEnv, {
    HOME: work,
    XDG_CONFIG_HOME: path.join(work, 'config'),
    PATH: `${fakeBin}${path.delimiter}${process.env.PATH ?? ''}`,
    FAKE_R2_LOG: log,
    PUBLIC_MEDIA_MANIFEST_BASE: baseUrl,
    GABI_DB_DIR: mirror,
    // Sempre uma pasta do teste: nunca a `.r2-copy` de verdade do dono.
    GABI_R2_COPY_DIR: options.copyDir ?? copy,
    R2_BUCKET_NAME: BUCKET,
    CLOUDFLARE_ACCOUNT_ID: 'conta-de-teste',
    ...(options.transport === 'rest' ? { CLOUDFLARE_API_TOKEN: 'token-de-teste' } : {}),
  });

  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ['--experimental-strip-types', '--import', FAKE_FETCH, `scripts/${script}`, ...args],
      { cwd: PACKAGE_DIR, env: childEnv }
    );
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    child.on('close', (status) => {
      const calls = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
      resolve({ status, out, calls: calls.filter(Boolean) });
    });
  });
}

/** A marca do `db:pull`, com campos trocados por `patch`. */
function writeMarker(dir: string, patch: Record<string, unknown> = {}): void {
  writeFileSync(
    path.join(dir, '.r2-copy.json'),
    JSON.stringify({
      source: R2_SOURCE,
      pulledAt: new Date().toISOString(),
      complete: true,
      ...patch,
    })
  );
}

/** Uma cópia do R2 como o `db:pull` a deixa, com o conteúdo de `from`. */
function markedCopy(dir: string, from: string, complete = true): void {
  cpSync(from, dir, { recursive: true });
  writeMarker(dir, { complete });
}

/**
 * O "R2" do teste é `http://127.0.0.1`, que o push recusa como origem: depois de um pull de
 * verdade contra ele, a marca passa a dizer que veio do R2, como num pull contra o bucket.
 */
function asIfPulledFromR2(dir: string): void {
  const marker = JSON.parse(readFileSync(path.join(dir, '.r2-copy.json'), 'utf8'));
  writeMarker(dir, { ...marker, source: R2_SOURCE });
}

describe('db:push nunca publica o fixture (#476)', { timeout: CLI_TIMEOUT }, () => {
  it.each(['wrangler', 'rest'] as const)(
    'sem cópia do db:pull, recusa e não grava (%s)',
    async (transport) => {
      const { status, out, calls } = await run('push.ts', ['--push', `--only=${FYLHAS}`], {
        transport,
      });
      expect(status, out).not.toBe(0);
      expect(out).toMatch(/não é uma cópia completa do R2/);
      expect(calls, out).toEqual([]);
    }
  );

  it('sem --only, recusa: um documento por vez', async () => {
    markedCopy(copy, mirror);
    writeFileSync(path.join(copy, FYLHAS), JSON.stringify(R2_FYLHAS));
    for (const args of [['--push'], ['--push', `--only=${FYLHAS}`, '--only=site.json']]) {
      const { status, out, calls } = await run('push.ts', args);
      expect(status, out).not.toBe(0);
      expect(out).toMatch(/um por vez: --only=<caminho>/);
      expect(calls, out).toEqual([]);
    }
  });

  it('recusa a cópia no lugar do fixture, dentro dele ou no GABI_DB_DIR', async () => {
    writeMarker(mirror);
    const before = snapshot(FIXTURE_DB);
    for (const copyDir of [FIXTURE_DB, path.join(FIXTURE_DB, 'showcase'), mirror, work]) {
      const { status, out, calls } = await run('push.ts', ['--push', `--only=${FYLHAS}`], {
        copyDir,
      });
      expect(status, `${copyDir}\n${out}`).not.toBe(0);
      expect(out).toMatch(/não pode ser o fixture dos testes/);
      expect(calls, out).toEqual([]);
    }
    expect(snapshot(FIXTURE_DB)).toEqual(before);
  });

  it('recusa uma cópia de um db:pull que não terminou', async () => {
    markedCopy(copy, mirror, false);
    writeFileSync(path.join(copy, FYLHAS), JSON.stringify(R2_FYLHAS));
    const { status, out, calls } = await run('push.ts', ['--push', `--only=${FYLHAS}`]);
    expect(status, out).not.toBe(0);
    expect(out).toMatch(/não é uma cópia completa do R2/);
    expect(calls, out).toEqual([]);
  });

  // Um `spawn` do push por documento do fixture (uma dúzia): com a máquina ocupada, passa dos 30 s.
  it('nenhum documento do fixture vai ao R2, nem copiado para a cópia do R2', {
    timeout: 90_000,
  }, async () => {
    markedCopy(copy, FIXTURE_DB);
    for (const documentPath of fixtureDocuments()) {
      const { status, out, calls } = await run('push.ts', ['--push', `--only=${documentPath}`]);
      expect(status, `${documentPath}\n${out}`).not.toBe(0);
      expect(out).toMatch(/igual ao fixture dos testes/);
      expect(calls, out).toEqual([]);
    }
  });

  it('publica só o documento pedido, lido da cópia do R2', async () => {
    markedCopy(copy, mirror);
    writeFileSync(path.join(copy, FYLHAS), JSON.stringify(R2_FYLHAS));
    const before = snapshot(FIXTURE_DB);
    const { status, out, calls } = await run('push.ts', ['--push', `--only=${FYLHAS}`]);
    expect(status, out).toBe(0);
    expect(calls, out).toHaveLength(1);
    expect(calls[0]).toContain(`${BUCKET}/catalogs/${FYLHAS}`);
    expect(snapshot(FIXTURE_DB)).toEqual(before);
  });

  it('recusa um documento fora do schema ou desconhecido', async () => {
    markedCopy(copy, mirror);
    writeFileSync(path.join(copy, FYLHAS), JSON.stringify({ ...R2_FYLHAS, slug: 'outro' }));
    writeFileSync(path.join(copy, 'extra.json'), '{}');
    for (const [documentPath, message] of [
      [FYLHAS, /slug do case/],
      ['extra.json', /documento desconhecido/],
    ] as const) {
      const { status, out, calls } = await run('push.ts', ['--push', `--only=${documentPath}`]);
      expect(status, `${documentPath}\n${out}`).not.toBe(0);
      expect(out).toMatch(message);
      expect(calls, out).toEqual([]);
    }
  });
});

describe('db:reindex -- --push nunca publica o índice do fixture (#476)', {
  timeout: CLI_TIMEOUT,
}, () => {
  it('sem cópia do db:pull, recusa e não grava', async () => {
    const { status, out, calls } = await run('reindex.ts', ['--push']);
    expect(status, out).not.toBe(0);
    expect(out).toMatch(/não é uma cópia completa do R2/);
    expect(calls, out).toEqual([]);
  });

  it('recusa a cópia no lugar do fixture', async () => {
    const before = snapshot(FIXTURE_DB);
    for (const copyDir of [FIXTURE_DB, mirror]) {
      const { status, out, calls } = await run('reindex.ts', ['--push'], { copyDir });
      expect(status, `${copyDir}\n${out}`).not.toBe(0);
      expect(calls, out).toEqual([]);
    }
    expect(snapshot(FIXTURE_DB)).toEqual(before);
  });

  it('com a cópia do R2, reindexa e publica o db.json dela, sem tocar no fixture', async () => {
    markedCopy(copy, mirror);
    const mirrorIndex = readFileSync(path.join(mirror, 'db.json'), 'utf8');
    const { status, out, calls } = await run('reindex.ts', ['--push']);
    expect(status, out).toBe(0);
    expect(calls, out).toHaveLength(1);
    expect(calls[0]).toContain(`${BUCKET}/catalogs/db.json`);
    expect(readFileSync(path.join(mirror, 'db.json'), 'utf8')).toBe(mirrorIndex);
  });
});

describe('db:pull nunca grava no fixture (#476)', { timeout: CLI_TIMEOUT }, () => {
  it('baixa para a cópia do R2 e deixa o fixture com os textos de teste', async () => {
    const { status, out } = await run('pull.ts', []);
    expect(status, out).toBe(0);
    // A cópia tem o R2: o case real de Fylhas, sem A Leste, e a marca de completa.
    expect(JSON.parse(readFileSync(path.join(copy, FYLHAS), 'utf8'))).toEqual(R2_FYLHAS);
    expect(existsSync(path.join(copy, A_LESTE))).toBe(false);
    expect(JSON.parse(readFileSync(path.join(copy, '.r2-copy.json'), 'utf8')).complete).toBe(true);
    // O GABI_DB_DIR (cópia do fixture) segue com o texto de fixture e com A Leste.
    expect(readFileSync(path.join(mirror, FYLHAS), 'utf8')).toBe(fixtureText(FYLHAS));
    expect(readFileSync(path.join(mirror, A_LESTE), 'utf8')).toBe(fixtureText(A_LESTE));
  });

  it('recusa gravar no fixture, dentro dele, no GABI_DB_DIR ou numa pasta alheia', async () => {
    const alheia = path.join(work, 'alheia');
    mkdirSync(alheia, { recursive: true });
    writeFileSync(path.join(alheia, 'notas.txt'), 'não é uma cópia do R2');
    const before = snapshot(FIXTURE_DB);
    const mirrorBefore = snapshot(mirror);
    for (const copyDir of [FIXTURE_DB, path.join(FIXTURE_DB, 'showcase'), mirror, alheia]) {
      const { status, out } = await run('pull.ts', [], { copyDir });
      expect(status, `${copyDir}\n${out}`).not.toBe(0);
    }
    expect(snapshot(FIXTURE_DB)).toEqual(before);
    expect(snapshot(mirror)).toEqual(mirrorBefore);
    expect(readdirSync(alheia)).toEqual(['notas.txt']);
  });

  it('a cópia baixada serve de fonte para o push de um documento', async () => {
    const pulled = await run('pull.ts', []);
    expect(pulled.status, pulled.out).toBe(0);
    // A marca diz de onde a cópia veio: o "R2" do teste, em http://127.0.0.1, que não é o R2.
    expect(JSON.parse(readFileSync(path.join(copy, '.r2-copy.json'), 'utf8')).source).toBe(baseUrl);
    for (const [script, args] of [
      ['push.ts', ['--push', `--only=${FYLHAS}`]],
      ['reindex.ts', ['--push']],
    ] as const) {
      const refused = await run(script, [...args]);
      expect(refused.status, `${script}\n${refused.out}`).not.toBe(0);
      expect(refused.out).toMatch(/que não é o R2/);
      expect(refused.calls, refused.out).toEqual([]);
    }
    asIfPulledFromR2(copy);
    const { status, out, calls } = await run('push.ts', [`--only=${FYLHAS}`, '--push']);
    expect(status, out).toBe(0);
    expect(calls, out).toHaveLength(1);
  });
});

describe('JSON quebrado no bucket: a Reserva funciona (#476)', { timeout: CLI_TIMEOUT }, () => {
  it('o pull pula o documento quebrado, termina, e o push publica o conserto', async () => {
    const first = await run('pull.ts', []);
    expect(first.status, first.out).toBe(0);
    expect(existsSync(path.join(copy, LANGART))).toBe(true);
    r2Docs.set(LANGART, BROKEN);
    try {
      const { status, out } = await run('pull.ts', []);
      expect(status, out).toBe(0);
      expect(out).toContain(`JSON quebrado no bucket: ${LANGART} (não copiado)`);
      // A versão anterior saiu da cópia, e a marca terminou completa.
      expect(existsSync(path.join(copy, LANGART))).toBe(false);
      expect(JSON.parse(readFileSync(path.join(copy, '.r2-copy.json'), 'utf8')).complete).toBe(
        true
      );
    } finally {
      r2Docs.set(LANGART, fixtureJson(LANGART));
    }
    // O dono recria o case na cópia e o publica.
    writeFileSync(
      path.join(copy, LANGART),
      JSON.stringify({ ...fixtureJson(LANGART), description: 'Consertado pelo dono.' })
    );
    asIfPulledFromR2(copy);
    const { status, out, calls } = await run('push.ts', ['--push', `--only=${LANGART}`]);
    expect(status, out).toBe(0);
    expect(calls, out).toHaveLength(1);
    expect(calls[0]).toContain(`${BUCKET}/catalogs/${LANGART}`);
  });

  it('o reindex --push recusa enquanto um catálogo quebrado no bucket falta na cópia', async () => {
    r2Docs.set(COLAGENS, BROKEN);
    try {
      const { status, out } = await run('pull.ts', []);
      expect(status, out).toBe(0);
      expect(out).toContain(`JSON quebrado no bucket: ${COLAGENS} (não copiado)`);
      const marker = JSON.parse(readFileSync(path.join(copy, '.r2-copy.json'), 'utf8'));
      expect(marker.complete).toBe(true);
      expect(marker.broken).toEqual([COLAGENS]);
    } finally {
      r2Docs.set(COLAGENS, fixtureJson(COLAGENS));
    }
    // O "R2" do teste não lista A Leste, mas as listagens do fixture sim: a cópia fica coerente.
    cpSync(path.join(FIXTURE_DB, A_LESTE), path.join(copy, A_LESTE));
    asIfPulledFromR2(copy);
    // Sem o manifesto, o db.json sairia com colagens vazias, calado.
    const refused = await run('reindex.ts', ['--push']);
    expect(refused.status, refused.out).not.toBe(0);
    expect(refused.out).toMatch(/que o bucket tinha com JSON quebrado/);
    expect(refused.calls, refused.out).toEqual([]);
    // O dono recria o manifesto na cópia: o reindex volta a publicar.
    cpSync(path.join(FIXTURE_DB, COLAGENS), path.join(copy, COLAGENS));
    const { status, out, calls } = await run('reindex.ts', ['--push']);
    expect(status, out).toBe(0);
    expect(calls, out).toHaveLength(1);
    expect(calls[0]).toContain(`${BUCKET}/catalogs/db.json`);
  });
});

describe('links na cópia do R2 não levam ao fixture (#476)', { timeout: CLI_TIMEOUT }, () => {
  it('o pull não grava através de uma pasta showcase que é link', async () => {
    const fora = path.join(work, 'fora', 'showcase');
    for (const target of [path.join(mirror, 'showcase'), fora]) {
      rmSync(copy, { recursive: true, force: true });
      rmSync(path.dirname(fora), { recursive: true, force: true });
      mkdirSync(fora, { recursive: true });
      const first = await run('pull.ts', []);
      expect(first.status, first.out).toBe(0);
      rmSync(path.join(copy, 'showcase'), { recursive: true, force: true });
      symlinkSync(target, path.join(copy, 'showcase'), 'dir');
      const mirrorBefore = snapshot(mirror);
      const { status, out } = await run('pull.ts', []);
      expect(status, `${target}\n${out}`).not.toBe(0);
      expect(snapshot(mirror)).toEqual(mirrorBefore);
      expect(readdirSync(fora)).toEqual([]);
    }
  });

  it('o pull desfaz um hard link em vez de gravar através dele', async () => {
    const first = await run('pull.ts', []);
    expect(first.status, first.out).toBe(0);
    rmSync(path.join(copy, FYLHAS));
    linkSync(path.join(mirror, FYLHAS), path.join(copy, FYLHAS));
    const { status, out } = await run('pull.ts', []);
    expect(status, out).toBe(0);
    expect(readFileSync(path.join(mirror, FYLHAS), 'utf8')).toBe(fixtureText(FYLHAS));
    expect(JSON.parse(readFileSync(path.join(copy, FYLHAS), 'utf8'))).toEqual(R2_FYLHAS);
  });

  it('push e reindex recusam uma cópia com link simbólico ou hard link', async () => {
    markedCopy(copy, mirror);
    writeFileSync(path.join(copy, FYLHAS), JSON.stringify(R2_FYLHAS));
    rmSync(path.join(copy, 'showcase'), { recursive: true, force: true });
    symlinkSync(path.join(mirror, 'showcase'), path.join(copy, 'showcase'), 'dir');
    for (const [script, args] of [
      ['push.ts', ['--push', `--only=${FYLHAS}`]],
      ['reindex.ts', ['--push']],
    ] as const) {
      const { status, out, calls } = await run(script, [...args]);
      expect(status, `${script}\n${out}`).not.toBe(0);
      expect(out).toMatch(/link simbólico na cópia do R2/);
      expect(calls, out).toEqual([]);
    }

    rmSync(copy, { recursive: true, force: true });
    markedCopy(copy, mirror);
    rmSync(path.join(copy, 'site.json'));
    linkSync(path.join(mirror, 'site.json'), path.join(copy, 'site.json'));
    const { status, out, calls } = await run('push.ts', ['--push', '--only=site.json']);
    expect(status, out).not.toBe(0);
    expect(out).toMatch(/hard link na cópia do R2/);
    expect(calls, out).toEqual([]);
  });
});

describe('a marca da cópia diz de onde e de quando ela veio (#476)', {
  timeout: CLI_TIMEOUT,
}, () => {
  // Dois `spawn` (push e reindex) por marca, onze marcas: passa dos 30 s com a máquina ocupada.
  it('recusa marca sem source ou pulledAt, e origem que não é o R2', {
    timeout: 90_000,
  }, async () => {
    markedCopy(copy, mirror);
    writeFileSync(path.join(copy, FYLHAS), JSON.stringify(R2_FYLHAS));
    const cases: [Record<string, unknown>, RegExp][] = [
      [{ source: undefined }, /não tem "source" e "pulledAt" válidos/],
      [{ pulledAt: undefined }, /não tem "source" e "pulledAt" válidos/],
      [{ pulledAt: 'ontem' }, /não tem "source" e "pulledAt" válidos/],
      // O servidor do fixture dos E2E.
      [{ source: 'http://localhost:4399/catalogs' }, /que não é o R2/],
      [{ source: `http://127.0.0.1:4399/catalogs` }, /que não é o R2/],
      [{ source: 'http://r2.exemplo.test/catalogs' }, /que não é o R2/],
      [{ source: baseUrl }, /que não é o R2/],
      // `broken` fora do formato: uma string, caminhos fora de `catalogs/`, um número.
      [{ broken: COLAGENS }, /"broken" inválido/],
      [{ broken: ['../db/site.json'] }, /"broken" inválido/],
      [{ broken: ['/etc/site.json'] }, /"broken" inválido/],
      [{ broken: [42] }, /"broken" inválido/],
    ];
    for (const [patch, message] of cases) {
      writeMarker(copy, patch);
      for (const [script, args] of [
        ['push.ts', ['--push', `--only=${FYLHAS}`]],
        ['reindex.ts', ['--push']],
      ] as const) {
        const { status, out, calls } = await run(script, [...args]);
        expect(status, `${script} ${JSON.stringify(patch)}\n${out}`).not.toBe(0);
        expect(out).toMatch(message);
        expect(calls, out).toEqual([]);
      }
    }
  });

  it('mostra a origem e avisa quando a cópia passou de 6 horas', async () => {
    markedCopy(copy, mirror);
    writeFileSync(path.join(copy, FYLHAS), JSON.stringify(R2_FYLHAS));
    const fresh = await run('push.ts', [`--only=${FYLHAS}`]);
    expect(fresh.status, fresh.out).toBe(0);
    expect(fresh.out).toContain(`cópia do R2: ${R2_SOURCE}, baixada em`);
    expect(fresh.out).not.toContain('aviso: a cópia tem');
    const old = new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString();
    writeMarker(copy, { pulledAt: old });
    for (const [script, args] of [
      ['push.ts', [`--only=${FYLHAS}`]],
      ['reindex.ts', ['--push']],
    ] as const) {
      const { status, out } = await run(script, [...args]);
      expect(status, out).toBe(0);
      expect(out).toContain(`cópia do R2: ${R2_SOURCE}, baixada em ${old}`);
      expect(out).toContain('aviso: a cópia tem 7 horas');
    }
  });
});

describe('nenhum script de package.json leva o fixture ao R2 (#476)', () => {
  it('nenhum script cita packages/catalog/db junto de wrangler, r2 ou --remote', () => {
    const manifests = [
      'package.json',
      ...['apps', 'packages'].flatMap((group) =>
        readdirSync(path.join(REPO_ROOT, group))
          .map((name) => `${group}/${name}/package.json`)
          .filter((rel) => existsSync(path.join(REPO_ROOT, rel)))
      ),
    ];
    expect(manifests).toContain('packages/catalog/package.json');
    const offenders: string[] = [];
    for (const rel of manifests) {
      const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, rel), 'utf8'));
      // Dentro do pacote do catálogo, o fixture também aparece como `db/…`.
      const fixture =
        rel === 'packages/catalog/package.json'
          ? /packages\/catalog\/db|(^|[\s=:'"])\.?\/?db\//
          : /packages\/catalog\/db/;
      for (const [name, command] of Object.entries(pkg.scripts ?? {}) as [string, string][]) {
        if (fixture.test(command) && /wrangler|\br2\b|--remote/.test(command)) {
          offenders.push(`${rel} → ${name}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
