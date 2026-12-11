import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  assertSafeKey,
  backupBucket,
  copyToDestination,
  loadBackup,
  objectPath,
  verifyDestination,
} from '../scripts/lib/bucket-copy.ts';
import {
  listAllObjects,
  parseListedObject,
  type R2Endpoint,
  retryPolicy,
} from '../scripts/lib/r2-objects.ts';
import { createMemoryR2 } from './fixtures/memory-r2.ts';

/**
 * Cópia do bucket entre contas (#681): backup, plano, cópia e conferência contra um R2 em memória
 * (`fixtures/memory-r2.ts`). Os casos do aceite (objeto novo, alterado, igual, ausente e com
 * metadado diferente; nada gravado sem `--push`; erro quando algo não bate) e os defeitos que as
 * salvaguardas existem para pegar (bytes trocados no download, metadado perdido no upload, lista
 * cortada, origem mudando no meio).
 */
const MEDIA = { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000, immutable' };
const DOC = { contentType: 'application/json', cacheControl: 'public, max-age=60' };

const SOURCE: R2Endpoint = {
  accountId: 'origem',
  bucket: 'gabi-archive-media',
  token: 'token-origem',
};
const DEST: R2Endpoint = { accountId: 'destino', bucket: 'gabi-media', token: 'token-destino' };

const bytes = (text: string) => new Uint8Array(Buffer.from(text));
const sha256 = (data: Uint8Array) => createHash('sha256').update(data).digest('hex');
const quiet = () => {};

let r2: ReturnType<typeof createMemoryR2>;
let work: string;
let backupDir: string;

function seedSource(count = 3): void {
  r2.put('origem', SOURCE.bucket, 'catalogs/db.json', bytes('{"cases":[]}'), DOC);
  for (let index = 0; index < count; index += 1) {
    r2.put(
      'origem',
      SOURCE.bucket,
      `archive/peca-${String(index).padStart(3, '0')}.jpg`,
      bytes(`jpeg ${index}`),
      MEDIA
    );
  }
}

const destKeys = () => [...r2.buckets('destino', DEST.bucket).keys()].sort();
const writes = () => r2.calls.filter((call) => /^(PUT|DELETE) /.test(call));

beforeEach(() => {
  r2 = createMemoryR2({
    publicHost: 'media.test',
    publicBucket: `destino/${DEST.bucket}`,
    requireAuth: true,
  });
  vi.stubGlobal('fetch', r2.fetch);
  work = mkdtempSync(path.join(tmpdir(), 'gabi-bucket-copy-'));
  backupDir = path.join(work, 'backup');
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(work, { recursive: true, force: true });
});

describe('leitura da API', () => {
  it('rejects a list item out of the expected shape instead of guessing', () => {
    expect(() => parseListedObject({ key: 'a', size: '3', etag: 'x' })).toThrow(/size/);
    expect(() => parseListedObject({ key: 'a', size: 3 })).toThrow(/etag/);
    expect(() =>
      parseListedObject({ key: 'a', size: 3, etag: 'x', http_metadata: { contentType: 1 } })
    ).toThrow(/contentType/);
    expect(parseListedObject({ key: 'a', size: 3, etag: '"abc"' }).etag).toBe('abc');
  });

  it('reads every page by cursor and by start_after, and they agree', async () => {
    seedSource(1234);
    const listed = await listAllObjects(SOURCE);
    expect(listed).toHaveLength(1235);
    expect(new Set(listed.map((object) => object.key)).size).toBe(1235);
  });

  it.each([99, 100, 999, 1000])(
    'accepts a list that ends exactly at a page boundary (%i objects plus the db.json)',
    async (count) => {
      // `seedSource` acrescenta o db.json: 99 e 999 dão listas de 100 e 1000, páginas cheias.
      seedSource(count);
      expect(await listAllObjects(SOURCE)).toHaveLength(count + 1);
    }
  );

  it('fails when a full page comes without is_truncated (a silently cut list)', async () => {
    seedSource(1500);
    r2.faults.hideTruncation = true;
    await expect(listAllObjects(SOURCE)).rejects.toThrow(/página cheia/);
  });
});

describe('backup', () => {
  it('writes every object, a manifest and a SHA256SUMS that match the source', async () => {
    seedSource();
    const manifest = await backupBucket(SOURCE, backupDir, quiet);
    expect(manifest.objectCount).toBe(4);
    expect(manifest.source).toEqual({ accountId: 'origem', bucket: SOURCE.bucket });
    for (const entry of manifest.objects) {
      const file = readFileSync(objectPath(backupDir, entry.key));
      expect(sha256(file)).toBe(entry.sha256);
    }
    const sums = readFileSync(path.join(backupDir, 'SHA256SUMS'), 'utf8');
    expect(sums).toContain('  objects/catalogs/db.json');
    expect(
      manifest.objects.find((entry) => entry.key === 'catalogs/db.json')?.httpMetadata
    ).toEqual(DOC);
    expect(writes()).toEqual([]);
  });

  it('fails when a download does not match the etag (md5) of the list', async () => {
    seedSource();
    r2.faults.corruptGet.add('archive/peca-001.jpg');
    await expect(backupBucket(SOURCE, backupDir, quiet)).rejects.toThrow(/md5 .* não bate/);
  });

  it('stops before downloading when the list comes without http_metadata', async () => {
    seedSource();
    r2.faults.omitHttpMetadata = true;
    await expect(backupBucket(SOURCE, backupDir, quiet)).rejects.toThrow(
      /sem contentType ou cacheControl/
    );
    expect(r2.calls.some((call) => /^GET origem\/[^/]+\/.+/.test(call))).toBe(false);
  });

  it('fails when the Get Object headers disagree with the list metadata', async () => {
    seedSource();
    r2.faults.wrongGetCacheControl.add('archive/peca-000.jpg');
    await expect(backupBucket(SOURCE, backupDir, quiet)).rejects.toThrow(
      /Cache-Control do Get Object/
    );
  });

  it('fails when a download is shorter than the size in the list', async () => {
    seedSource();
    r2.faults.shortGet.add('archive/peca-002.jpg');
    await expect(backupBucket(SOURCE, backupDir, quiet)).rejects.toThrow(/baixou \d+ bytes/);
  });

  it('fails when the source changes during the backup (someone saved in the panel)', async () => {
    seedSource();
    r2.faults.afterList = (call) => {
      // Depois das duas listas iniciais (cursor e start_after), antes da lista final.
      if (call === 2) {
        r2.put('origem', SOURCE.bucket, 'archive/nova.jpg', bytes('nova'), MEDIA);
      }
    };
    await expect(backupBucket(SOURCE, backupDir, quiet)).rejects.toThrow(
      /entrou: "archive\/nova\.jpg"/
    );
  });

  it('refuses a key that would escape the backup folder', async () => {
    expect(() => assertSafeKey('../fora.jpg')).toThrow();
    expect(() => assertSafeKey('a//b.jpg')).toThrow();
    r2.put('origem', SOURCE.bucket, 'archive/../../fora.jpg', bytes('x'), MEDIA);
    await expect(backupBucket(SOURCE, backupDir, quiet)).rejects.toThrow(/caminho seguro/);
  });

  it('loadBackup refuses a backup whose file changed on disk', async () => {
    seedSource();
    await backupBucket(SOURCE, backupDir, quiet);
    writeFileSync(objectPath(backupDir, 'archive/peca-000.jpg'), 'outra coisa');
    await expect(loadBackup(backupDir)).rejects.toThrow(/não bate com o manifesto/);
  });
});

describe('copy', () => {
  async function backup() {
    seedSource();
    await backupBucket(SOURCE, backupDir, quiet);
    return loadBackup(backupDir);
  }

  it('writes nothing without push, and plans new, changed, equal and extra', async () => {
    const manifest = await backup();
    // Igual, conteúdo diferente, metadado diferente e uma sobra; peca-002 e o db.json faltam.
    r2.put('destino', DEST.bucket, 'archive/peca-000.jpg', bytes('jpeg 0'), MEDIA);
    r2.put('destino', DEST.bucket, 'archive/peca-001.jpg', bytes('outra'), MEDIA);
    r2.put('destino', DEST.bucket, 'catalogs/db.json', bytes('{"cases":[]}'), {
      contentType: 'application/json',
    });
    r2.put('destino', DEST.bucket, 'archive/sobra.jpg', bytes('sobra'), MEDIA);
    const before = r2.calls.length;

    const { plan, written } = await copyToDestination(backupDir, manifest, DEST, {
      push: false,
      log: quiet,
    });

    expect(written).toEqual([]);
    expect(writes()).toEqual([]);
    expect(r2.calls.slice(before).every((call) => call.startsWith('GET destino/'))).toBe(true);
    expect(plan.missing).toEqual(['archive/peca-002.jpg']);
    expect(plan.changed.map((item) => item.key)).toEqual([
      'archive/peca-001.jpg',
      'catalogs/db.json',
    ]);
    expect(plan.changed[1].reasons.join()).toMatch(/cacheControl/);
    expect(plan.equal).toEqual(['archive/peca-000.jpg']);
    expect(plan.extra).toEqual(['archive/sobra.jpg']);
  });

  it('with push writes only what is missing or changed, never deletes, and the result verifies', async () => {
    // O destino tem o que sobrou de um ensaio, gravado antes do backup da virada.
    const before = { lastModified: '2026-01-01T00:00:00.000Z' };
    r2.put('destino', DEST.bucket, 'archive/peca-000.jpg', bytes('jpeg 0'), MEDIA, before);
    r2.put('destino', DEST.bucket, 'archive/peca-001.jpg', bytes('outra'), MEDIA, before);
    const manifest = await backup();

    const { written } = await copyToDestination(backupDir, manifest, DEST, {
      push: true,
      log: quiet,
    });

    expect(written).toEqual(['archive/peca-001.jpg', 'archive/peca-002.jpg', 'catalogs/db.json']);
    expect(writes().every((call) => call.startsWith('PUT destino/'))).toBe(true);
    expect(r2.calls.some((call) => call.startsWith('DELETE'))).toBe(false);
    const report = await verifyDestination(manifest, DEST, { source: SOURCE, log: quiet });
    expect(report.ok, JSON.stringify(report)).toBe(true);
    expect(report.sourceDrift).toEqual([]);
  });

  it('sends the standard Cache-Control, which the API stores, not cf-r2-cache-control (#829)', async () => {
    const sent: Headers[] = [];
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init: RequestInit = {}) => {
      if (init.method === 'PUT') {
        sent.push(new Headers(init.headers));
      }
      return r2.fetch(input, init);
    });
    const manifest = await backup();

    await copyToDestination(backupDir, manifest, DEST, { push: true, log: quiet });

    expect(sent).toHaveLength(4);
    for (const headers of sent) {
      expect(headers.get('cache-control')).toMatch(/^public, max-age=/);
      expect(headers.has('cf-r2-cache-control')).toBe(false);
    }
    const stored = r2.buckets('destino', DEST.bucket);
    expect(stored.get('archive/peca-000.jpg')?.httpMetadata).toEqual(MEDIA);
    expect(stored.get('catalogs/db.json')?.httpMetadata).toEqual(DOC);
  });

  it('a second run with nothing changed writes nothing (repeat mode)', async () => {
    const manifest = await backup();
    await copyToDestination(backupDir, manifest, DEST, { push: true, log: quiet });
    const firstWrites = writes().length;
    const { written } = await copyToDestination(backupDir, manifest, DEST, {
      push: true,
      log: quiet,
    });
    expect(written).toEqual([]);
    expect(writes().length).toBe(firstWrites);
  });

  it('refuses to overwrite what the destination saved after the backup (new panel edits)', async () => {
    const manifest = await backup();
    await copyToDestination(backupDir, manifest, DEST, { push: true, log: quiet });
    // A Gabi edita no painel novo depois do backup: o db.json do destino fica mais novo.
    const later = new Date(Date.parse(manifest.startedAt) + 60_000).toISOString();
    r2.put('destino', DEST.bucket, 'catalogs/db.json', bytes('{"cases":["novo"]}'), DOC, {
      lastModified: later,
    });
    const before = writes().length;

    await expect(
      copyToDestination(backupDir, manifest, DEST, { push: true, log: quiet })
    ).rejects.toThrow(/gravados depois do backup[\s\S]*"catalogs\/db.json"/);
    expect(writes().length).toBe(before);
    expect(
      Buffer.from(
        r2.buckets('destino', DEST.bucket).get('catalogs/db.json')?.bytes ?? []
      ).toString()
    ).toBe('{"cases":["novo"]}');

    // Só com a confirmação explícita a versão do backup volta.
    const { written } = await copyToDestination(backupDir, manifest, DEST, {
      push: true,
      overwriteNewer: true,
      log: quiet,
    });
    expect(written).toEqual(['catalogs/db.json']);
  });

  it.each([
    [
      'without last_modified',
      () => {
        r2.faults.omitLastModified = true;
      },
    ],
    [
      'with an unreadable last_modified',
      () => {
        r2.put('destino', DEST.bucket, 'archive/peca-001.jpg', bytes('outra'), MEDIA, {
          lastModified: 'ontem',
        });
      },
    ],
  ])('fails closed when a changed destination object comes %s', async (_case, setup) => {
    const old = { lastModified: '2026-01-01T00:00:00.000Z' };
    r2.put('destino', DEST.bucket, 'archive/peca-001.jpg', bytes('outra'), MEDIA, old);
    const manifest = await backup();
    setup();
    await expect(
      copyToDestination(backupDir, manifest, DEST, { push: true, log: quiet })
    ).rejects.toThrow(/sem data legível[\s\S]*"archive\/peca-001.jpg"/);
    expect(writes()).toEqual([]);
  });

  it('refuses to copy onto the source bucket itself', async () => {
    const manifest = await backup();
    const self = { ...SOURCE };
    await expect(
      copyToDestination(backupDir, manifest, self, { push: true, log: quiet })
    ).rejects.toThrow(/próprio bucket de origem/);
    expect(writes()).toEqual([]);
  });

  it('refuses metadata it cannot write, before writing anything', async () => {
    r2.put('origem', SOURCE.bucket, 'archive/x.jpg', bytes('x'), {
      ...MEDIA,
      contentDisposition: 'inline',
    });
    r2.put('origem', SOURCE.bucket, 'archive/y.jpg', bytes('y'), MEDIA, {
      customMetadata: { autor: 'gabi' },
    });
    await backupBucket(SOURCE, backupDir, quiet);
    const manifest = await loadBackup(backupDir);
    await expect(
      copyToDestination(backupDir, manifest, DEST, { push: true, log: quiet })
    ).rejects.toThrow(/contentDisposition[\s\S]*custom_metadata\.autor/);
    expect(writes()).toEqual([]);
  });
});

describe('verify', () => {
  async function copied() {
    seedSource();
    await backupBucket(SOURCE, backupDir, quiet);
    const manifest = await loadBackup(backupDir);
    await copyToDestination(backupDir, manifest, DEST, { push: true, log: quiet });
    return manifest;
  }

  it('fails when the upload lost the Cache-Control', async () => {
    seedSource();
    await backupBucket(SOURCE, backupDir, quiet);
    const manifest = await loadBackup(backupDir);
    r2.faults.dropCacheControlOnPut = true;
    await copyToDestination(backupDir, manifest, DEST, { push: true, log: quiet });
    const report = await verifyDestination(manifest, DEST, { log: quiet });
    expect(report.ok).toBe(false);
    expect(report.mismatched).toHaveLength(4);
    expect(report.mismatched[0].reasons.join()).toMatch(/cacheControl/);
  });

  it('fails when the destination returns other bytes (sha256)', async () => {
    const manifest = await copied();
    r2.faults.corruptGet.add('archive/peca-001.jpg');
    const report = await verifyDestination(manifest, DEST, { log: quiet });
    expect(report.ok).toBe(false);
    expect(report.mismatched).toEqual([
      { key: 'archive/peca-001.jpg', reasons: ['bytes diferentes do backup (sha256)'] },
    ]);
  });

  it('fails when the destination Get Object headers disagree with its list', async () => {
    const manifest = await copied();
    r2.faults.wrongGetCacheControl.add('archive/peca-002.jpg');
    const report = await verifyDestination(manifest, DEST, { log: quiet });
    expect(report.ok).toBe(false);
    expect(report.mismatched.map((item) => item.key)).toEqual(['archive/peca-002.jpg']);
    expect(report.mismatched[0].reasons.join()).toMatch(/Cache-Control do Get Object/);
  });

  it('fails on a missing object and on an extra one, without deleting the extra', async () => {
    const manifest = await copied();
    r2.buckets('destino', DEST.bucket).delete('archive/peca-000.jpg');
    r2.put('destino', DEST.bucket, 'archive/sobra.jpg', bytes('sobra'), MEDIA);
    const report = await verifyDestination(manifest, DEST, { log: quiet });
    expect(report.ok).toBe(false);
    expect(report.missing).toEqual(['archive/peca-000.jpg']);
    expect(report.extra).toEqual(['archive/sobra.jpg']);
    expect(destKeys()).toContain('archive/sobra.jpg');
  });

  it('fails when only the metadata of a source object changed after the backup', async () => {
    const manifest = await copied();
    r2.put('origem', SOURCE.bucket, 'catalogs/db.json', bytes('{"cases":[]}'), {
      ...DOC,
      cacheControl: 'no-store',
    });
    const report = await verifyDestination(manifest, DEST, { source: SOURCE, log: quiet });
    expect(report.sourceDrift).toEqual(['mudou: "catalogs/db.json"']);
  });

  it('fails when the source changed after the backup', async () => {
    const manifest = await copied();
    r2.put('origem', SOURCE.bucket, 'archive/peca-001.jpg', bytes('editada'), MEDIA);
    const report = await verifyDestination(manifest, DEST, { source: SOURCE, log: quiet });
    expect(report.ok).toBe(false);
    expect(report.sourceDrift).toEqual(['mudou: "archive/peca-001.jpg"']);
  });

  it('checks the public URL: headers, and CORS for the canvas', async () => {
    const manifest = await copied();
    const publicBase = 'https://media.test';
    expect((await verifyDestination(manifest, DEST, { publicBase, log: quiet })).ok).toBe(true);
    r2.faults.noCors = true;
    const report = await verifyDestination(manifest, DEST, { publicBase, log: quiet });
    expect(report.ok).toBe(false);
    expect(report.publicProblems?.[0].reasons.join()).toMatch(/access-control-allow-origin/);
  });
});

describe('rede (#828)', () => {
  const realDelays = retryPolicy.delaysMs;
  const getKey = (account: string, bucket: string, key: string) =>
    `GET ${account}/${bucket}/${key}`;

  beforeEach(() => {
    retryPolicy.delaysMs = [0, 0];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    retryPolicy.delaysMs = realDelays;
    vi.restoreAllMocks();
  });

  it('a dropped connection or a 503 is retried, and the backup comes out the same', async () => {
    seedSource();
    const key = 'archive/peca-001.jpg';
    r2.faults.dropConnection.set(getKey('origem', SOURCE.bucket, key), 1);
    r2.faults.dropBody.set(getKey('origem', SOURCE.bucket, key), 1);
    r2.faults.serverError.set(`GET origem/${SOURCE.bucket}`, 1);

    const manifest = await backupBucket(SOURCE, backupDir, quiet);

    expect(manifest.objectCount).toBe(4);
    const entry = manifest.objects.find((object) => object.key === key);
    expect(sha256(readFileSync(objectPath(backupDir, key)))).toBe(entry?.sha256);
    expect(r2.calls.filter((call) => call === getKey('origem', SOURCE.bucket, key))).toHaveLength(
      3
    );
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringMatching(/terminated; tentando de novo \(2\/3\)/)
    );
  });

  it('copy --push and verify go on when a PUT or a destination GET drops once', async () => {
    seedSource();
    await backupBucket(SOURCE, backupDir, quiet);
    const manifest = await loadBackup(backupDir);
    r2.faults.dropConnection.set(`PUT destino/${DEST.bucket}/catalogs/db.json`, 1);
    r2.faults.dropBody.set(getKey('destino', DEST.bucket, 'archive/peca-002.jpg'), 1);

    const { written } = await copyToDestination(backupDir, manifest, DEST, {
      push: true,
      log: quiet,
    });
    const report = await verifyDestination(manifest, DEST, { source: SOURCE, log: quiet });

    expect(written).toHaveLength(4);
    expect(report.ok, JSON.stringify(report)).toBe(true);
  });

  it('gives up after 3 attempts, naming the key', async () => {
    seedSource();
    r2.faults.dropConnection.set(getKey('origem', SOURCE.bucket, 'catalogs/db.json'), 3);
    await expect(backupBucket(SOURCE, backupDir, quiet)).rejects.toThrow(
      /Get Object "catalogs\/db\.json" .*falhou em 3 tentativas \(terminated\)/
    );
  });

  it('never retries a header the fetch refuses, nor repeats the token in a warning', async () => {
    const broken = { ...SOURCE, token: 'token-\norigem' };
    await expect(listAllObjects(broken)).rejects.toThrow(TypeError);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('never retries a 403 nor a checksum mismatch', async () => {
    seedSource();
    const wrongToken = { ...SOURCE, token: 'errado' };
    await expect(listAllObjects(wrongToken)).rejects.toThrow(/HTTP 403/);
    expect(r2.calls).toHaveLength(1);

    r2.faults.corruptGet.add('archive/peca-001.jpg');
    await expect(backupBucket(SOURCE, backupDir, quiet)).rejects.toThrow(/md5 .* não bate/);
    expect(
      r2.calls.filter((call) => call === getKey('origem', SOURCE.bucket, 'archive/peca-001.jpg'))
    ).toHaveLength(1);
  });
});
