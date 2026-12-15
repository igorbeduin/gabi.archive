import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, describe, it } from 'node:test';
import {
  ABOUT_CLIENTS_MAX,
  CONTACT_LINKS_MAX,
  CONTACT_SITE_LABEL_MAX,
  parseSiteConfig,
} from '@gabi/catalog';
import { onRequestGet, onRequestPut } from '../../functions/api/catalogs/[name].ts';
import {
  onRequestGet as onSiteGet,
  onRequestPut as onSitePut,
} from '../../functions/api/config/site.ts';
import { onRequestPost as onCheckPost } from '../../functions/api/db/check.ts';
import { onRequestPost as onReindexPost } from '../../functions/api/db/reindex.ts';
import { onRequestGet as onOrphansGet } from '../../functions/api/media/orphans.ts';
import { onRequestPost as onPrunePost } from '../../functions/api/media/prune.ts';
import { onRequestPost } from '../../functions/api/media/upload.ts';
import { onRequestDelete } from '../../functions/api/media.ts';
import {
  onRequestDelete as onShowcaseDelete,
  onRequestPut as onShowcasePut,
} from '../../functions/api/showcase/[slug].ts';
import type { R2BucketLike } from '../../functions/lib/bucket.ts';
import { fetchCatalogFromR2 } from '../../src/lib/admin-api.ts';
import { documentVersion, STALE_DOCUMENT_ERROR } from '../../src/lib/document-version.ts';

const BINDING_ERROR = 'Binding R2 ausente neste ambiente.';

const archiveManifest = {
  version: 1 as const,
  catalog: 'archive' as const,
  order: ['ph-1'],
  items: {
    'ph-1': {
      id: 'ph-1',
      key: 'archive/ph-1.jpg',
      alt: 'Peça',
      title: 'Peça',
      date: '2026',
      width: 10,
      height: 10,
      ext: 'jpg' as const,
    },
  },
};

const showcaseCase = {
  title: 'Langart',
  slug: 'langart',
  category: 'branding' as const,
  media: [],
};

type Store = Map<string, string>;

function memoryBucket(store: Store): R2BucketLike {
  return {
    async get(key: string) {
      const value = store.get(key);
      if (value === undefined) {
        return null;
      }
      return {
        text: async () => value,
        json: async () => JSON.parse(value) as unknown,
      };
    },
    async put(key: string, value: string | ArrayBuffer | ArrayBufferView) {
      if (typeof value === 'string') {
        store.set(key, value);
        return;
      }
      const bytes = ArrayBuffer.isView(value)
        ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
        : new Uint8Array(value);
      store.set(key, new TextDecoder().decode(bytes));
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list() {
      return { objects: [] };
    },
  } as R2BucketLike;
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

describe('GET /api/catalogs/:name', () => {
  it('returns 503 when the R2 binding is missing', async () => {
    const res = await onRequestGet({
      request: new Request('https://admin.test/api/catalogs/archive'),
      env: {},
      params: { name: 'archive' },
    });
    assert.equal(res.status, 503);
    assert.deepEqual(await readJson(res), { error: BINDING_ERROR });
  });

  it('returns 400 for an unknown catalog name', async () => {
    const res = await onRequestGet({
      request: new Request('https://admin.test/api/catalogs/nope'),
      env: { R2_BUCKET: memoryBucket(new Map()) },
      params: { name: 'nope' },
    });
    assert.equal(res.status, 400);
  });

  it('returns 404 when the object is missing', async () => {
    const res = await onRequestGet({
      request: new Request('https://admin.test/api/catalogs/archive'),
      env: { R2_BUCKET: memoryBucket(new Map()) },
      params: { name: 'archive' },
    });
    assert.equal(res.status, 404);
  });

  it('returns the JSON stored at catalogs/{name}.manifest.json', async () => {
    const store = new Map<string, string>([
      ['catalogs/archive.manifest.json', JSON.stringify(archiveManifest)],
    ]);
    const res = await onRequestGet({
      request: new Request('https://admin.test/api/catalogs/archive'),
      env: { R2_BUCKET: memoryBucket(store) },
      params: { name: 'archive' },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await readJson(res), archiveManifest);
  });
});

describe('writes without R2 binding', () => {
  it('PUT catalog returns 503 and never storedInR2:false', async () => {
    const res = await onRequestPut({
      request: new Request('https://admin.test/api/catalogs/archive', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(archiveManifest),
      }),
      env: {},
      params: { name: 'archive' },
    });
    assert.equal(res.status, 503);
    const body = await readJson(res);
    assert.equal(body.error, BINDING_ERROR);
    assert.equal('storedInR2' in body, false);
  });

  it('POST upload returns 503', async () => {
    const form = new FormData();
    form.append('file', new File(['abc'], 'ph-1.jpg', { type: 'image/jpeg' }));
    form.append('key', 'archive/ph-1.jpg');
    const res = await onRequestPost({
      request: new Request('https://admin.test/api/media/upload', { method: 'POST', body: form }),
      env: {},
    });
    assert.equal(res.status, 503);
    const body = await readJson(res);
    assert.equal(body.error, BINDING_ERROR);
    assert.equal('storedInR2' in body, false);
  });

  it('DELETE media returns 503', async () => {
    const res = await onRequestDelete({
      request: new Request('https://admin.test/api/media?key=archive/ph-1.jpg', {
        method: 'DELETE',
      }),
      env: {},
    });
    assert.equal(res.status, 503);
    const body = await readJson(res);
    assert.equal(body.error, BINDING_ERROR);
    assert.equal('storedInR2' in body, false);
  });

  it('PUT showcase returns 503', async () => {
    const res = await onShowcasePut({
      request: new Request('https://admin.test/api/showcase/langart', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(showcaseCase),
      }),
      env: {},
      params: { slug: 'langart' },
    });
    assert.equal(res.status, 503);
    const body = await readJson(res);
    assert.equal(body.error, BINDING_ERROR);
    assert.equal('storedInR2' in body, false);
  });

  it('PUT catalog success omits storedInR2', async () => {
    const store = new Map<string, string>();
    const res = await onRequestPut({
      request: new Request('https://admin.test/api/catalogs/archive', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(archiveManifest),
      }),
      env: { R2_BUCKET: memoryBucket(store) },
      params: { name: 'archive' },
    });
    assert.equal(res.status, 200);
    const body = await readJson(res);
    assert.equal(body.success, true);
    assert.equal(body.key, 'catalogs/archive.manifest.json');
    assert.equal('storedInR2' in body, false);
    assert.equal(
      store.get('catalogs/archive.manifest.json')?.includes('"catalog": "archive"'),
      true
    );
  });
});

describe('fetchCatalogFromR2', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('GETs /api/catalogs/:name with credentials include', async () => {
    const calls: Array<{ url: string; credentials: RequestCredentials | undefined }> = [];
    globalThis.fetch = async (input, init) => {
      calls.push({
        url: String(input),
        credentials: init?.credentials,
      });
      return new Response(JSON.stringify(archiveManifest), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const payload = await fetchCatalogFromR2('archive');
    assert.deepEqual(payload, archiveManifest);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, '/api/catalogs/archive');
    assert.equal(calls[0]?.credentials, 'include');
  });
});

const musicManifest = {
  version: 1 as const,
  catalog: 'music' as const,
  mode: 'loop' as const,
  order: ['lullaby'],
  items: {
    lullaby: {
      id: 'lullaby',
      key: 'music/lullaby-abc.mp3',
      title: 'Happy Lullaby',
      ext: 'mp3' as const,
    },
  },
};

describe('music catalog (#39)', () => {
  it('PUT stores catalogs/music.manifest.json', async () => {
    const store = new Map<string, string>();
    const res = await onRequestPut({
      request: new Request('https://admin.test/api/catalogs/music', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(musicManifest),
      }),
      env: { R2_BUCKET: memoryBucket(store) },
      params: { name: 'music' },
    });
    assert.equal(res.status, 200);
    assert.equal(store.has('catalogs/music.manifest.json'), true);
  });

  it('PUT rejects a track with a non-audio ext', async () => {
    const bad = {
      ...musicManifest,
      items: { lullaby: { ...musicManifest.items.lullaby, ext: 'wav' } },
    };
    const res = await onRequestPut({
      request: new Request('https://admin.test/api/catalogs/music', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(bad),
      }),
      env: { R2_BUCKET: memoryBucket(new Map()) },
      params: { name: 'music' },
    });
    assert.equal(res.status, 400);
  });

  it('reindex lists music when the manifest exists, and skips it when it does not', async () => {
    const emptyDirectory = (category: string) =>
      JSON.stringify({ version: 1, catalog: 'directory', category, order: [], items: {} });
    const store = new Map<string, string>([
      ['catalogs/archive.manifest.json', JSON.stringify({ ...archiveManifest })],
      ['catalogs/branding.manifest.json', emptyDirectory('branding')],
      ['catalogs/trabalhos.manifest.json', emptyDirectory('trabalhos')],
    ]);
    const env = { R2_BUCKET: memoryBucket(store) };

    assert.equal((await onReindexPost({ env })).status, 200);
    const without = JSON.parse(store.get('catalogs/db.json') || '{}');
    assert.equal(without.catalogs.music, undefined);

    store.set('catalogs/music.manifest.json', JSON.stringify(musicManifest));
    assert.equal((await onReindexPost({ env })).status, 200);
    const withMusic = JSON.parse(store.get('catalogs/db.json') || '{}');
    assert.equal(withMusic.catalogs.music.path, 'music.manifest.json');
    assert.equal(withMusic.catalogs.music.count, 1);
  });

  it('reindex falha com o motivo quando as Colagens ou a playlist existem e são inválidas (#204)', async () => {
    const emptyDirectory = (category: string) =>
      JSON.stringify({ version: 1, catalog: 'directory', category, order: [], items: {} });
    const base = () =>
      new Map<string, string>([
        ['catalogs/archive.manifest.json', JSON.stringify({ ...archiveManifest })],
        ['catalogs/branding.manifest.json', emptyDirectory('branding')],
        ['catalogs/trabalhos.manifest.json', emptyDirectory('trabalhos')],
        ['catalogs/db.json', JSON.stringify({ marker: 'anterior' })],
      ]);

    // Ausente: catálogo vazio, como antes.
    const absent = base();
    assert.equal((await onReindexPost({ env: { R2_BUCKET: memoryBucket(absent) } })).status, 200);
    assert.equal(JSON.parse(absent.get('catalogs/db.json') || '{}').catalogs.colagens.count, 0);

    // Inválido: 500 com o motivo, e o índice anterior fica intacto.
    for (const [key, label] of [
      [
        'catalogs/colagens.manifest.json',
        /documento inválido no bucket \(catalogs\/colagens\.manifest\.json\)/,
      ],
      [
        'catalogs/music.manifest.json',
        /documento inválido no bucket \(catalogs\/music\.manifest\.json\)/,
      ],
    ] as const) {
      const store = base();
      store.set(
        key,
        JSON.stringify({ version: 1, catalog: 'nao-e-isso', order: ['x'], items: {} })
      );
      const res = await onReindexPost({ env: { R2_BUCKET: memoryBucket(store) } });
      assert.equal(res.status, 500, key);
      assert.match(((await res.json()) as { error: string }).error, label);
      assert.equal(store.get('catalogs/db.json'), JSON.stringify({ marker: 'anterior' }), key);
    }

    // Erro de leitura do R2: também falha, sem regravar o índice.
    const store = base();
    store.set('catalogs/colagens.manifest.json', JSON.stringify({}));
    const inner = memoryBucket(store);
    const failing: R2BucketLike = {
      ...inner,
      get: async (key: string) => {
        if (key === 'catalogs/colagens.manifest.json') {
          throw new Error('R2 indisponível');
        }
        return inner.get(key);
      },
    };
    const res = await onReindexPost({ env: { R2_BUCKET: failing } });
    assert.equal(res.status, 500);
    assert.match(((await res.json()) as { error: string }).error, /R2 indisponível/);
    assert.equal(store.get('catalogs/db.json'), JSON.stringify({ marker: 'anterior' }));
  });

  it('reindex indexes a listed case by its slug, not by its item id (#89)', async () => {
    const directory = (category: string, items: Record<string, string>) =>
      JSON.stringify({
        version: 1,
        catalog: 'directory',
        category,
        order: Object.keys(items),
        items: Object.fromEntries(
          Object.entries(items).map(([id, slug]) => [
            id,
            { id, slug, title: slug, category, hover: { key: `showcase/${slug}/hover` } },
          ])
        ),
      });
    const caseDocument = (slug: string) => JSON.stringify({ ...showcaseCase, title: slug, slug });
    const store = new Map<string, string>([
      ['catalogs/archive.manifest.json', JSON.stringify({ ...archiveManifest })],
      // Created in the admin: the id stays `projeto-<ts>` while the slug follows the title.
      [
        'catalogs/branding.manifest.json',
        directory('branding', { 'projeto-abc': 'estudio-aurora' }),
      ],
      ['catalogs/trabalhos.manifest.json', directory('trabalhos', {})],
      ['catalogs/showcase/estudio-aurora.json', caseDocument('estudio-aurora')],
      // A leftover case whose slug matches a listed id must stay out.
      ['catalogs/showcase/projeto-abc.json', caseDocument('projeto-abc')],
    ]);
    const bucket: R2BucketLike = {
      ...memoryBucket(store),
      async list(options) {
        const prefix = options?.prefix ?? '';
        const keys = [...store.keys()].filter((key) => key.startsWith(prefix));
        return { objects: keys.map((key) => ({ key })) };
      },
    };

    assert.equal((await onReindexPost({ env: { R2_BUCKET: bucket } })).status, 200);
    const index = JSON.parse(store.get('catalogs/db.json') || '{}');
    assert.deepEqual(
      index.projects.map((project: { slug: string }) => project.slug),
      ['estudio-aurora']
    );
  });

  it('reindex falha com a key se um case listado é inválido; um case solto inválido é pulado (#205, #212)', async () => {
    const directory = (items: Record<string, string>) =>
      JSON.stringify({
        version: 1,
        catalog: 'directory',
        category: 'branding',
        order: Object.keys(items),
        items: Object.fromEntries(
          Object.entries(items).map(([id, slug]) => [
            id,
            { id, slug, title: slug, category: 'branding', hover: { key: 'hover/x.jpg' } },
          ])
        ),
      });
    const caseDocument = (slug: string) => JSON.stringify({ ...showcaseCase, title: slug, slug });
    const store = new Map<string, string>([
      ['catalogs/archive.manifest.json', JSON.stringify({ ...archiveManifest })],
      // Escrito à mão no bucket: o case listado `aurora-ruim` declara um slug que o índice não aceita.
      ['catalogs/branding.manifest.json', directory({ a: 'estudio-aurora', b: 'aurora-ruim' })],
      [
        'catalogs/trabalhos.manifest.json',
        JSON.stringify({
          version: 1,
          catalog: 'directory',
          category: 'trabalhos',
          order: [],
          items: {},
        }),
      ],
      ['catalogs/showcase/estudio-aurora.json', caseDocument('estudio-aurora')],
      ['catalogs/showcase/aurora-ruim.json', caseDocument('Aurora_Ruim')],
    ]);
    const bucket: R2BucketLike = {
      ...memoryBucket(store),
      async list(options) {
        const prefix = options?.prefix ?? '';
        const keys = [...store.keys()].filter((key) => key.startsWith(prefix));
        return { objects: keys.map((key) => ({ key })) };
      },
    };

    // Listado e inválido: o projeto sumiria do site calado. Falha com a key, sem regravar o índice.
    store.set('catalogs/db.json', JSON.stringify({ marker: 'anterior' }));
    const res = await onReindexPost({ env: { R2_BUCKET: bucket } });
    assert.equal(res.status, 500);
    assert.match(
      ((await res.json()) as { error: string }).error,
      /documento inválido no bucket \(catalogs\/showcase\/aurora-ruim\.json\)/
    );
    assert.equal(store.get('catalogs/db.json'), JSON.stringify({ marker: 'anterior' }));

    // Fora da lista (sobra de um projeto removido): é pulado, e o índice dos saudáveis sai.
    store.set('catalogs/branding.manifest.json', directory({ a: 'estudio-aurora' }));
    assert.equal((await onReindexPost({ env: { R2_BUCKET: bucket } })).status, 200);
    const index = JSON.parse(store.get('catalogs/db.json') || '{}');
    assert.deepEqual(
      index.projects.map((project: { slug: string }) => project.slug),
      ['estudio-aurora']
    );
  });

  it('reindex falha com a key se falta o case de um projeto listado ou um catálogo obrigatório é inválido (#212)', async () => {
    const directory = (items: Record<string, string>) =>
      JSON.stringify({
        version: 1,
        catalog: 'directory',
        category: 'branding',
        order: Object.keys(items),
        items: Object.fromEntries(
          Object.entries(items).map(([id, slug]) => [
            id,
            { id, slug, title: slug, category: 'branding', hover: { key: 'hover/x.jpg' } },
          ])
        ),
      });
    const base = () =>
      new Map<string, string>([
        ['catalogs/archive.manifest.json', JSON.stringify({ ...archiveManifest })],
        ['catalogs/branding.manifest.json', directory({ a: 'estudio-aurora' })],
        [
          'catalogs/trabalhos.manifest.json',
          JSON.stringify({
            version: 1,
            catalog: 'directory',
            category: 'trabalhos',
            order: [],
            items: {},
          }),
        ],
        ['catalogs/db.json', JSON.stringify({ marker: 'anterior' })],
      ]);
    const listing = (store: Map<string, string>): R2BucketLike => ({
      ...memoryBucket(store),
      async list(options) {
        const prefix = options?.prefix ?? '';
        return {
          objects: [...store.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })),
        };
      },
    });

    // Listado e sem case: some do site calado. Falha com o slug, sem regravar o índice.
    const noCase = base();
    const res = await onReindexPost({ env: { R2_BUCKET: listing(noCase) } });
    assert.equal(res.status, 500);
    assert.match(
      ((await res.json()) as { error: string }).error,
      /projeto listado sem case válido no bucket: estudio-aurora/
    );
    assert.equal(noCase.get('catalogs/db.json'), JSON.stringify({ marker: 'anterior' }));

    // Catálogo obrigatório inválido: a key vem na mensagem.
    const badArchive = base();
    badArchive.set('catalogs/archive.manifest.json', JSON.stringify({ version: 1, catalog: 'x' }));
    badArchive.set(
      'catalogs/showcase/estudio-aurora.json',
      JSON.stringify({ ...showcaseCase, title: 'a', slug: 'estudio-aurora' })
    );
    const bad = await onReindexPost({ env: { R2_BUCKET: listing(badArchive) } });
    assert.equal(bad.status, 500);
    assert.match(
      ((await bad.json()) as { error: string }).error,
      /documento inválido no bucket \(catalogs\/archive\.manifest\.json\)/
    );
  });

  it('DELETE media removes a music object', async () => {
    const store = new Map<string, string>([['music/lullaby-abc.mp3', 'bytes']]);
    const res = await onRequestDelete({
      request: new Request('https://admin.test/api/media?key=music%2Flullaby-abc.mp3', {
        method: 'DELETE',
      }),
      env: { R2_BUCKET: memoryBucket(store) },
    });
    assert.equal(res.status, 200);
    assert.equal(store.has('music/lullaby-abc.mp3'), false);
  });
});

describe('media routes only touch media prefixes (#47)', () => {
  it('DELETE refuses database documents', async () => {
    const store = new Map<string, string>([['catalogs/db.json', '{}']]);
    const res = await onRequestDelete({
      request: new Request('https://admin.test/api/media?key=catalogs%2Fdb.json', {
        method: 'DELETE',
      }),
      env: { R2_BUCKET: memoryBucket(store) },
    });
    assert.equal(res.status, 400);
    assert.equal(store.has('catalogs/db.json'), true);
  });

  it('upload confere tipo e tamanho e grava o tipo da tabela (#207)', async () => {
    const upload = async (key: string, file: File) => {
      const store = new Map<string, string>();
      const metadata: Record<string, unknown> = {};
      const bucket: R2BucketLike = {
        ...memoryBucket(store),
        async put(k: string, value: string | ArrayBuffer | ArrayBufferView, options?: unknown) {
          metadata[k] = (options as { httpMetadata?: unknown } | undefined)?.httpMetadata;
          store.set(k, typeof value === 'string' ? value : 'bytes');
        },
      };
      const form = new FormData();
      form.append('file', file);
      form.append('key', key);
      const res = await onRequestPost({
        request: new Request('https://admin.test/api/media/upload', { method: 'POST', body: form }),
        env: { R2_BUCKET: bucket },
      });
      return { res, store, metadata };
    };

    // Tipo que bate: grava, com o contentType da tabela.
    const ok = await upload(
      'colagens/ceu-abc.png',
      new File(['x'], 'ceu.png', { type: 'image/png' })
    );
    assert.equal(ok.res.status, 200);
    assert.equal(
      (ok.metadata['colagens/ceu-abc.png'] as { contentType: string }).contentType,
      'image/png'
    );

    // Tipo vazio (mp3 em alguns sistemas): grava com o tipo da tabela, não o do cliente.
    const mp3 = await upload('music/faixa-abc.mp3', new File(['x'], 'faixa.mp3', { type: '' }));
    assert.equal(mp3.res.status, 200);
    assert.equal(
      (mp3.metadata['music/faixa-abc.mp3'] as { contentType: string }).contentType,
      'audio/mpeg'
    );

    // HTML com extensão de imagem, stem sem extensão, extensão fora da tabela, arquivo grande.
    const big = new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'grande.png', {
      type: 'image/png',
    });
    for (const [key, file, reason] of [
      [
        'colagens/x-abc.png',
        new File(['<script>'], 'x.png', { type: 'text/html' }),
        /não pode ser enviado/,
      ],
      // Propriedades herdadas de um objeto não podem valer como extensão.
      [
        'colagens/x.constructor',
        new File(['<html>'], 'x', { type: '' }),
        /\.constructor não aceita/,
      ],
      ['colagens/x.__proto__', new File(['<html>'], 'x', { type: '' }), /\.__proto__ não aceita/],
      ['colagens/x-abc', new File(['x'], 'x.png', { type: 'image/png' }), /sem extensão/],
      ['archive/x-abc.svg', new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }), /\.svg/],
      ['archive/grande-abc.png', big, /maior que 25 MB/],
    ] as const) {
      const { res, store } = await upload(key, file);
      assert.equal(res.status, 400, key);
      assert.match(((await res.json()) as { error: string }).error, reason);
      assert.equal(store.size, 0, key);
    }

    // Corpo declarado maior que o maior teto: 413 antes de ler o multipart.
    const huge = await onRequestPost({
      request: new Request('https://admin.test/api/media/upload', {
        method: 'POST',
        headers: { 'content-length': String(200 * 1024 * 1024) },
        body: 'x',
      }),
      env: { R2_BUCKET: memoryBucket(new Map()) },
    });
    assert.equal(huge.status, 413);
  });

  it('upload refuses database documents', async () => {
    const store = new Map<string, string>();
    const form = new FormData();
    form.append('file', new File(['{}'], 'db.json', { type: 'application/json' }));
    form.append('key', 'catalogs/archive.manifest.json');
    const res = await onRequestPost({
      request: new Request('https://admin.test/api/media/upload', { method: 'POST', body: form }),
      env: { R2_BUCKET: memoryBucket(store) },
    });
    assert.equal(res.status, 400);
    assert.equal(store.size, 0);
  });
});

/** Bucket com listagem por prefixo e data de upload (para os órfãos). */
function listingBucket(objects: Record<string, { body: string; uploaded?: Date }>): R2BucketLike {
  const store = new Map(Object.entries(objects));
  return {
    async get(key: string) {
      const object = store.get(key);
      return object
        ? { text: async () => object.body, json: async () => JSON.parse(object.body) as unknown }
        : null;
    },
    async put(key: string, value: string) {
      store.set(key, { body: String(value), uploaded: new Date() });
    },
    async delete(key: string | string[]) {
      for (const each of Array.isArray(key) ? key : [key]) {
        store.delete(each);
      }
    },
    async list(options?: { prefix?: string }) {
      return {
        objects: [...store.entries()]
          .filter(([key]) => key.startsWith(options?.prefix ?? ''))
          .map(([key, object]) => ({ key, uploaded: object.uploaded })),
      };
    },
    has: (key: string) => store.has(key),
  } as R2BucketLike & { has(key: string): boolean };
}

const OLD = new Date('2026-01-01T00:00:00Z');

function dbObjects() {
  const doc = (value: unknown) => ({ body: JSON.stringify(value), uploaded: OLD });
  const directory = (category: 'branding' | 'trabalhos') => ({
    version: 1,
    catalog: 'directory',
    category,
    order: [],
    items: {},
  });
  return {
    'catalogs/db.json': doc({}),
    'catalogs/archive.manifest.json': doc(archiveManifest),
    'catalogs/branding.manifest.json': doc(directory('branding')),
    'catalogs/trabalhos.manifest.json': doc(directory('trabalhos')),
    // archiveManifest usa archive/ph-1.jpg (chave com extensão).
    'archive/ph-1.jpg': { body: 'bytes', uploaded: OLD },
    'archive/velho.jpg': { body: 'bytes', uploaded: OLD },
    'archive/recem-enviado.jpg': { body: 'bytes', uploaded: new Date() },
  };
}

function pruneRequest(keys: unknown) {
  return new Request('https://admin.test/api/media/prune', {
    method: 'POST',
    body: JSON.stringify({ keys }),
  });
}

describe('POST /api/media/prune (#60)', () => {
  it('deletes keys the database no longer uses and keeps the ones it still uses', async () => {
    const bucket = listingBucket(dbObjects()) as R2BucketLike & { has(key: string): boolean };
    const res = await onPrunePost({
      request: pruneRequest(['archive/velho.jpg', 'archive/ph-1.jpg']),
      env: { R2_BUCKET: bucket },
    });
    assert.equal(res.status, 200);
    const body = await readJson(res);
    assert.deepEqual(body.deleted, ['archive/velho.jpg']);
    assert.deepEqual(body.kept, ['archive/ph-1.jpg']);
    assert.equal(bucket.has('archive/velho.jpg'), false);
    assert.equal(bucket.has('archive/ph-1.jpg'), true);
  });

  it('refuses database documents and malformed lists', async () => {
    const bucket = listingBucket(dbObjects()) as R2BucketLike & { has(key: string): boolean };
    for (const keys of [['catalogs/db.json'], 'archive/velho.jpg', undefined]) {
      const res = await onPrunePost({ request: pruneRequest(keys), env: { R2_BUCKET: bucket } });
      assert.equal(res.status, 400);
    }
    assert.equal(bucket.has('catalogs/db.json'), true);
  });

  it('deletes nothing when the database cannot be read', async () => {
    const objects = dbObjects() as Record<string, { body: string; uploaded?: Date }>;
    delete objects['catalogs/db.json'];
    const bucket = listingBucket(objects) as R2BucketLike & { has(key: string): boolean };
    const res = await onPrunePost({
      request: pruneRequest(['archive/velho.jpg']),
      env: { R2_BUCKET: bucket },
    });
    assert.equal(res.status, 500);
    assert.equal(bucket.has('archive/velho.jpg'), true);
  });
});

describe('prune protects every kind of reference (#60)', () => {
  function fullDb() {
    const doc = (value: unknown) => ({ body: JSON.stringify(value), uploaded: OLD });
    const objects = dbObjects() as Record<string, { body: string; uploaded?: Date }>;
    objects['catalogs/branding.manifest.json'] = doc({
      version: 1,
      catalog: 'directory',
      category: 'branding',
      order: ['projeto-abc'],
      items: {
        'projeto-abc': {
          id: 'projeto-abc',
          slug: 'aurora',
          title: 'Aurora',
          category: 'branding',
          hover: { key: 'hover/aurora-1.jpg' },
        },
      },
    });
    objects['catalogs/showcase/aurora.json'] = doc({
      title: 'Aurora',
      slug: 'aurora',
      category: 'branding',
      media: [{ type: 'video', src: 'videos/aurora.mp4', alt: '' }],
    });
    // Case tirado da listagem (fora do ar), mas guardado: a mídia dele fica.
    objects['catalogs/showcase/guardado.json'] = doc({
      title: 'Guardado',
      slug: 'guardado',
      category: 'trabalhos',
      media: [{ type: 'gif', src: 'showcase/guardado.gif', alt: '' }],
    });
    objects['catalogs/colagens.manifest.json'] = doc({
      version: 1,
      catalog: 'colagens',
      order: ['p'],
      items: { p: { id: 'p', key: 'colagens/p', alt: '', width: 1, height: 1 } },
    });
    objects['catalogs/music.manifest.json'] = doc({
      version: 1,
      catalog: 'music',
      mode: 'loop',
      order: ['t'],
      items: { t: { id: 't', key: 'music/t.mp3', title: 'T', ext: 'mp3' } },
    });
    return objects;
  }

  it('keeps hover, case media (listed or parked), colagens and music', async () => {
    const keys = [
      'hover/aurora-1.jpg',
      'videos/aurora.mp4',
      'showcase/guardado.gif',
      'colagens/p.jpg',
      'music/t.mp3',
      'archive/velho.jpg',
    ];
    const res = await onPrunePost({
      request: pruneRequest(keys),
      env: { R2_BUCKET: listingBucket(fullDb()) },
    });
    const body = await readJson(res);
    assert.deepEqual(body.deleted, ['archive/velho.jpg']);
    assert.deepEqual(
      (body.kept as string[]).sort(),
      keys.filter((k) => k !== 'archive/velho.jpg').sort()
    );
  });

  it('deletes nothing when a case document is unreadable or a listing is missing', async () => {
    const broken = fullDb();
    broken['catalogs/showcase/quebrado.json'] = { body: '{"slug": 1}', uploaded: OLD };
    const noBranding = fullDb();
    delete noBranding['catalogs/branding.manifest.json'];
    for (const objects of [broken, noBranding]) {
      const bucket = listingBucket(objects) as R2BucketLike & { has(key: string): boolean };
      const res = await onPrunePost({
        request: pruneRequest(['archive/velho.jpg']),
        env: { R2_BUCKET: bucket },
      });
      assert.equal(res.status, 500);
      assert.equal(bucket.has('archive/velho.jpg'), true);
    }
  });

  it('keeps the share image when site.json points at the bucket', async () => {
    const objects = fullDb();
    const site = JSON.parse(
      readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
    );
    site.site.ogImage = 'branding/og.jpg';
    objects['catalogs/site.json'] = { body: JSON.stringify(site), uploaded: OLD };
    const res = await onPrunePost({
      request: pruneRequest(['branding/og.jpg']),
      env: { R2_BUCKET: listingBucket(objects) },
    });
    assert.deepEqual((await readJson(res)).kept, ['branding/og.jpg']);
  });
});

describe('cópias menores no prune e na limpeza (#696)', () => {
  const COPY_KEYS = [
    'archive/ph-1-320w-mk1.webp',
    'archive/ph-1-aux-320w-mk1.webp',
    'colagens/p-320w-mk1.webp',
  ];
  const ORPHAN = 'archive/orfa-320w-mk1.webp';

  /** O banco com cópias na principal, na auxiliar e na colagem, e uma cópia que ninguém cita. */
  function objectsWithCopies() {
    const objects = dbObjects() as Record<string, { body: string; uploaded?: Date }>;
    const copies = (key: string) => [{ width: 320, key }];
    const archive = JSON.parse(objects['catalogs/archive.manifest.json'].body);
    const item = archive.items[archive.order[0]];
    item.copies = copies(COPY_KEYS[0]);
    item.images = [
      {
        key: 'archive/ph-1-aux',
        width: 900,
        height: 600,
        formats: [],
        copies: copies(COPY_KEYS[1]),
      },
    ];
    objects['catalogs/archive.manifest.json'] = { body: JSON.stringify(archive), uploaded: OLD };
    objects['catalogs/colagens.manifest.json'] = {
      body: JSON.stringify({
        version: 1,
        catalog: 'colagens',
        order: ['p'],
        items: {
          p: {
            id: 'p',
            key: 'colagens/p',
            title: '',
            width: 900,
            height: 900,
            copies: copies(COPY_KEYS[2]),
          },
        },
      }),
      uploaded: OLD,
    };
    for (const key of [...COPY_KEYS, ORPHAN]) {
      objects[key] = { body: 'bytes', uploaded: OLD };
    }
    return objects;
  }

  it('a cópia citada não é órfã, e a que ninguém cita continua sendo achada', async () => {
    const res = await onOrphansGet({ env: { R2_BUCKET: listingBucket(objectsWithCopies()) } });
    assert.deepEqual((await readJson(res)).orphans, [ORPHAN, 'archive/velho.jpg']);
  });

  it('o prune nunca apaga a cópia citada e apaga a que sobrou', async () => {
    const bucket = listingBucket(objectsWithCopies()) as R2BucketLike & {
      has(key: string): boolean;
    };
    const res = await onPrunePost({
      request: pruneRequest([...COPY_KEYS, ORPHAN]),
      env: { R2_BUCKET: bucket },
    });
    const body = await readJson(res);
    assert.deepEqual(body.deleted, [ORPHAN]);
    assert.deepEqual(body.kept, COPY_KEYS);
    for (const key of COPY_KEYS) {
      assert.equal(bucket.has(key), true, key);
    }
  });
});

describe('vídeo do Acervo no prune e na limpeza (#814)', () => {
  const VIDEOS = ['archive/ph-1-mk1.mp4', 'archive/ph-1-aux-mk2.webm'];
  const ORPHAN = 'archive/video-velho.mp4';

  /** A principal e uma auxiliar em vídeo (a key é o objeto), e um vídeo que ninguém cita. */
  function objectsWithVideos() {
    const objects = dbObjects() as Record<string, { body: string; uploaded?: Date }>;
    const archive = JSON.parse(objects['catalogs/archive.manifest.json'].body);
    const { ext: _ext, ...item } = archive.items[archive.order[0]];
    archive.items[archive.order[0]] = {
      ...item,
      key: VIDEOS[0],
      images: [{ key: VIDEOS[1], width: 1080, height: 1350 }],
    };
    objects['catalogs/archive.manifest.json'] = { body: JSON.stringify(archive), uploaded: OLD };
    for (const key of [...VIDEOS, ORPHAN]) {
      objects[key] = { body: 'bytes', uploaded: OLD };
    }
    return objects;
  }

  it('o vídeo citado por uma peça não é órfão; o que ninguém cita é', async () => {
    const res = await onOrphansGet({ env: { R2_BUCKET: listingBucket(objectsWithVideos()) } });
    const orphans = (await readJson(res)).orphans as string[];
    assert.ok(orphans.includes(ORPHAN));
    for (const key of VIDEOS) {
      assert.ok(!orphans.includes(key), key);
    }
  });

  it('o prune nunca apaga o vídeo citado e apaga o que sobrou', async () => {
    const bucket = listingBucket(objectsWithVideos()) as R2BucketLike & {
      has(key: string): boolean;
    };
    const res = await onPrunePost({
      request: pruneRequest([...VIDEOS, ORPHAN]),
      env: { R2_BUCKET: bucket },
    });
    const body = await readJson(res);
    assert.deepEqual(body.deleted, [ORPHAN]);
    assert.deepEqual(body.kept, VIDEOS);
    for (const key of VIDEOS) {
      assert.equal(bucket.has(key), true, key);
    }
  });
});

describe('GET /api/media/orphans (#60)', () => {
  it('lists unused media older than 24 h, not documents nor fresh uploads', async () => {
    const res = await onOrphansGet({ env: { R2_BUCKET: listingBucket(dbObjects()) } });
    assert.equal(res.status, 200);
    assert.deepEqual((await readJson(res)).orphans, ['archive/velho.jpg']);
  });
});

describe('POST /api/media/upload cache (#49)', () => {
  it('stores media with the long immutable Cache-Control, like the ingest', async () => {
    const puts: { key: string; options: unknown }[] = [];
    const bucket = {
      async put(key: string, _value: unknown, options?: unknown) {
        puts.push({ key, options });
      },
      async get() {
        return null;
      },
      async delete() {},
      async list() {
        return { objects: [] };
      },
    } as R2BucketLike;
    const form = new FormData();
    form.append('file', new File(['x'], 'a.png', { type: 'image/png' }));
    form.append('key', 'archive/a-123.png');
    const res = await onRequestPost({
      request: new Request('https://admin.test/api/media/upload', { method: 'POST', body: form }),
      env: { R2_BUCKET: bucket },
    });
    assert.equal(res.status, 200);
    assert.deepEqual(puts[0]?.options, {
      httpMetadata: {
        contentType: 'image/png',
        cacheControl: 'public, max-age=31536000, immutable',
      },
    });
  });
});

/**
 * Bucket com etag e `onlyIf.etagMatches`, como o R2: o put condicional que não
 * casa devolve null e não grava. `beforePut` simula outra aba salvando entre a
 * leitura e a escrita.
 */
function versionedBucket(store: Store, beforePut?: () => void): R2BucketLike {
  const etags = new Map<string, number>();
  let next = 1;
  const write = (key: string, value: string) => {
    store.set(key, value);
    etags.set(key, next++);
  };
  for (const key of store.keys()) {
    etags.set(key, next++);
  }
  return {
    async get(key: string) {
      const value = store.get(key);
      if (value === undefined) {
        return null;
      }
      return {
        etag: String(etags.get(key)),
        text: async () => value,
        json: async () => JSON.parse(value) as unknown,
      };
    },
    async put(key: string, value: unknown, options?: unknown) {
      beforePut?.();
      const match = (options as { onlyIf?: { etagMatches?: string } } | undefined)?.onlyIf
        ?.etagMatches;
      if (match !== undefined && String(etags.get(key)) !== match) {
        return null;
      }
      write(key, String(value));
      return {};
    },
    async delete(key: string) {
      store.delete(key);
    },
    async list() {
      return { objects: [] };
    },
  } as R2BucketLike;
}

function putArchive(store: Store, base: string | undefined, bucket = versionedBucket(store)) {
  return onRequestPut({
    request: new Request('https://admin.test/api/catalogs/archive', {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        ...(base === undefined ? {} : { 'x-base-version': base }),
      },
      body: JSON.stringify(archiveManifest),
    }),
    env: { R2_BUCKET: bucket },
    params: { name: 'archive' },
  });
}

describe('save from a stale tab (#93)', () => {
  const key = 'catalogs/archive.manifest.json';
  const newer = { ...archiveManifest, order: [], items: {} };

  it('documentVersion ignores key order and whitespace', async () => {
    const a = await documentVersion({ b: 1, a: { d: [1, 2], c: 'x' } });
    const b = await documentVersion(JSON.parse('{ "a": { "c": "x", "d": [1, 2] }, "b": 1 }'));
    assert.equal(a, b);
    assert.notEqual(a, await documentVersion({ b: 1, a: { d: [2, 1], c: 'x' } }));
  });

  it('PUT catalog refuses when R2 holds another version and writes nothing', async () => {
    const loaded = JSON.stringify(archiveManifest);
    const store: Store = new Map([[key, JSON.stringify(newer, null, 2)]]);
    const res = await putArchive(store, await documentVersion(JSON.parse(loaded)));
    assert.equal(res.status, 409);
    assert.equal((await readJson(res)).error, STALE_DOCUMENT_ERROR);
    assert.deepEqual(JSON.parse(store.get(key) ?? ''), newer);
  });

  it('PUT catalog writes when R2 still holds the loaded version, and returns the new one', async () => {
    const store: Store = new Map([[key, JSON.stringify(newer, null, 2)]]);
    const res = await putArchive(store, await documentVersion(newer));
    assert.equal(res.status, 200);
    const body = await readJson(res);
    assert.equal(body.version, await documentVersion(archiveManifest));
    assert.deepEqual(JSON.parse(store.get(key) ?? ''), archiveManifest);
  });

  it('PUT catalog refuses "none" when the document now exists, and accepts it when absent', async () => {
    const existing: Store = new Map([[key, JSON.stringify(newer)]]);
    assert.equal((await putArchive(existing, 'none')).status, 409);
    const empty: Store = new Map();
    assert.equal((await putArchive(empty, 'none')).status, 200);
    assert.equal(empty.has(key), true);
  });

  it('PUT catalog loses a write that lands between the check and the put', async () => {
    const store: Store = new Map([[key, JSON.stringify(newer)]]);
    let raced = false;
    const bucket = versionedBucket(store, () => {
      if (!raced) {
        raced = true;
        // A outra aba grava o mesmo conteúdo: o etag muda e o put condicional perde.
        bucket.put(key, JSON.stringify(newer));
      }
    });
    const res = await putArchive(store, await documentVersion(newer), bucket);
    assert.equal(res.status, 409);
    assert.deepEqual(JSON.parse(store.get(key) ?? ''), newer);
  });

  it('PUT without the header still writes (callers that do not track versions)', async () => {
    const store: Store = new Map([[key, JSON.stringify(newer)]]);
    assert.equal((await putArchive(store, undefined)).status, 200);
    assert.deepEqual(JSON.parse(store.get(key) ?? ''), archiveManifest);
  });

  it('PUT showcase refuses a stale case', async () => {
    const caseKey = 'catalogs/showcase/langart.json';
    const store: Store = new Map([[caseKey, JSON.stringify({ ...showcaseCase, media: [] })]]);
    const stale = await documentVersion({ ...showcaseCase, title: 'Antigo' });
    const res = await onShowcasePut({
      request: new Request('https://admin.test/api/showcase/langart', {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'x-base-version': stale },
        body: JSON.stringify({ ...showcaseCase, title: 'Novo' }),
      }),
      env: { R2_BUCKET: versionedBucket(store) },
      params: { slug: 'langart' },
    });
    assert.equal(res.status, 409);
    assert.equal(JSON.parse(store.get(caseKey) ?? '').title, 'Langart');
  });

  it('PUT site.json refuses a stale tab and writes from a fresh one (#130)', async () => {
    const siteKey = 'catalogs/site.json';
    const site = JSON.parse(
      readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
    );
    const newer = { ...site, about: { ...site.about, clients: ['Outra aba, Brasil'] } };
    const store: Store = new Map([[siteKey, JSON.stringify(newer, null, 2)]]);
    const bucket = versionedBucket(store);
    const putSite = async (base: string) =>
      onSitePut({
        request: new Request('https://admin.test/api/config/site', {
          method: 'PUT',
          headers: { 'content-type': 'application/json', 'x-base-version': base },
          body: JSON.stringify(site),
        }),
        env: { R2_BUCKET: bucket },
      });

    const stale = await putSite(await documentVersion(site));
    assert.equal(stale.status, 409);
    assert.equal((await readJson(stale)).error, STALE_DOCUMENT_ERROR);
    assert.deepEqual(JSON.parse(store.get(siteKey) ?? ''), newer);

    // A versão que a tela calcula do GET bate com a da Function.
    const loaded = await readJson(await onSiteGet({ env: { R2_BUCKET: bucket } }));
    const fresh = await putSite(await documentVersion(loaded));
    assert.equal(fresh.status, 200);
    assert.equal((await readJson(fresh)).version, await documentVersion(site));
    assert.deepEqual(JSON.parse(store.get(siteKey) ?? ''), site);
  });

  it('PUT site.json checks the menu colors (#748): hex by the schema, 4.5:1 contrast', async () => {
    const siteKey = 'catalogs/site.json';
    const site = JSON.parse(
      readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
    );
    const cases: [Record<string, string>, number][] = [
      // Cor clara no item e bandeja escura (a bandeja não leva letra): grava.
      [{ about: '#a8d8ea', colagensTray: '#1a1a1a' }, 200],
      // Fora do hex de 6 algarismos: o schema recusa, inclusive a tentativa de injeção de CSS.
      [{ about: 'pink' }, 400],
      [{ archive: '#ffc6f7;background:url(x)' }, 400],
      [{ colagensTray: '#fff' }, 400],
      // Contraste de 3,41:1 com a letra #1a1a1a: abaixo de 4,5:1.
      [{ branding: '#6e6e6e' }, 400],
    ];
    for (const [colors, status] of cases) {
      const store: Store = new Map();
      const res = await onSitePut({
        request: new Request('https://admin.test/api/config/site', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...site, colors }),
        }),
        env: { R2_BUCKET: memoryBucket(store) },
      });
      assert.equal(res.status, status, JSON.stringify(colors));
      assert.equal(store.has(siteKey), status === 200, JSON.stringify(colors));
      if (colors.branding) {
        // A mensagem usa o rótulo do item, não a chave do documento.
        assert.equal(
          (await readJson(res)).error,
          'A cor de “Branding” tem contraste abaixo de 4,5:1 com a letra preta.'
        );
      }
    }
  });

  it('PUT site.json checks the sparkles (#770): limits and hex, refused before the parse', async () => {
    const siteKey = 'catalogs/site.json';
    const site = JSON.parse(
      readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
    );
    const ok = { gradient: false, radius: 3, mix: true, mixEvery: 4, mixScale: 2.5 };
    const cases: [unknown, number, string?][] = [
      [ok, 200],
      [{ ...ok, colors: ['#F7F9FB', '#b9c0c9', '#6e7681'], gradient: true }, 200],
      // O mínimo é 1 px desde a #848.
      [{ ...ok, radius: 1 }, 200],
      [
        { ...ok, radius: 0.5 },
        400,
        'Brilhinhos: o tamanho das pequenas precisa ficar entre 1 e 10 px.',
      ],
      [{ ...ok, radius: 11 }, 400],
      [{ ...ok, mixEvery: 1 }, 400],
      [{ ...ok, mixEvery: 2.5 }, 400],
      [
        { ...ok, mixScale: 5 },
        400,
        'Brilhinhos: "Quantas vezes maior" precisa ficar entre 1,5 e 4.',
      ],
      // Mistura desligada: a frequência e o fator não valem, e o que estiver fora volta ao padrão.
      [{ ...ok, mix: false, mixEvery: 1, mixScale: 9 }, 200],
      [{ ...ok, colors: [] }, 400],
      [{ ...ok, colors: Array(7).fill('#ffffff') }, 400],
      [
        { ...ok, colors: ['#ffc6f7;background:url(x)'] },
        400,
        'Brilhinhos: a cor 1 precisa ser um hex de 6 algarismos, como #1a2b3c.',
      ],
      [{ ...ok, mix: 'sim' }, 400],
      ['rosa', 400],
    ];
    for (const [sparkles, status, message] of cases) {
      const store: Store = new Map();
      const res = await onSitePut({
        request: new Request('https://admin.test/api/config/site', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...site, sparkles }),
        }),
        env: { R2_BUCKET: memoryBucket(store) },
      });
      assert.equal(res.status, status, JSON.stringify(sparkles));
      // Nada gravado quando recusa (o parse descartaria o campo e gravaria o resto em silêncio).
      assert.equal(store.has(siteKey), status === 200, JSON.stringify(sparkles));
      if (message) {
        assert.equal((await readJson(res)).error, message);
      }
      if (status === 200) {
        // Hex em minúsculas, como o site lê.
        const stored = JSON.parse(store.get(siteKey) ?? '');
        assert.deepEqual(
          stored.sparkles.colors,
          (sparkles as { colors?: string[] }).colors?.map((c) => c.toLowerCase())
        );
        if ((sparkles as { mix?: boolean }).mix === false) {
          assert.equal(stored.sparkles.mixEvery, 4);
          assert.equal(stored.sparkles.mixScale, 2.5);
        }
      }
    }
  });

  it('PUT site.json with low contrast and bad sparkles shows both problems (#748, #770)', async () => {
    const site = JSON.parse(
      readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
    );
    const store: Store = new Map();
    const res = await onSitePut({
      request: new Request('https://admin.test/api/config/site', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...site,
          colors: { branding: '#6e6e6e' },
          sparkles: { gradient: false, radius: 50, mix: true, mixEvery: 4, mixScale: 2.5 },
        }),
      }),
      env: { R2_BUCKET: memoryBucket(store) },
    });
    assert.equal(res.status, 400);
    assert.equal(store.size, 0);
    assert.equal(
      (await readJson(res)).error,
      'A cor de “Branding” tem contraste abaixo de 4,5:1 com a letra preta. Brilhinhos: o tamanho das pequenas precisa ficar entre 1 e 10 px.'
    );
  });

  it('PUT site.json without the R2 binding returns 503, never storedInR2:false', async () => {
    const res = await onSitePut({
      request: new Request('https://admin.test/api/config/site', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: readFileSync(
          new URL('../../../../packages/catalog/db/site.json', import.meta.url),
          'utf8'
        ),
      }),
      env: {},
    });
    assert.equal(res.status, 503);
    assert.equal('storedInR2' in (await readJson(res)), false);
  });

  it('POST /api/db/check lists the documents that changed', async () => {
    const store: Store = new Map([
      [key, JSON.stringify(newer)],
      ['catalogs/showcase/langart.json', JSON.stringify(showcaseCase)],
    ]);
    const check = (documents: Record<string, string | null>) =>
      onCheckPost({
        request: new Request('https://admin.test/api/db/check', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ documents }),
        }),
        env: { R2_BUCKET: versionedBucket(store) },
      });

    const fresh = await check({
      'archive.manifest.json': await documentVersion(newer),
      'showcase/langart.json': await documentVersion(showcaseCase),
      'showcase/novo.json': null,
    });
    assert.deepEqual(await readJson(fresh), { stale: [] });

    const stale = await check({
      'archive.manifest.json': await documentVersion(archiveManifest),
      'showcase/langart.json': null,
    });
    assert.deepEqual(await readJson(stale), {
      stale: ['archive.manifest.json', 'showcase/langart.json'],
    });

    assert.equal((await check({ '../site.json': null })).status, 400);
  });
});

describe('DELETE /api/showcase/:slug com a versão base (#590)', () => {
  const caseKey = 'catalogs/showcase/langart.json';
  const deleteCase = (store: Store, base?: string) =>
    onShowcaseDelete({
      request: new Request('https://admin.test/api/showcase/langart', {
        method: 'DELETE',
        headers: base === undefined ? {} : { 'x-base-version': base },
      }),
      env: { R2_BUCKET: versionedBucket(store) },
      params: { slug: 'langart' },
    });

  it('apaga quando o R2 ainda tem a versão que a aba carregou', async () => {
    const store: Store = new Map([[caseKey, JSON.stringify(showcaseCase)]]);
    const res = await deleteCase(store, await documentVersion(showcaseCase));
    assert.equal(res.status, 200);
    assert.equal(store.has(caseKey), false);
  });

  it('recusa com 409 e não apaga o case que outra aba gravou depois', async () => {
    // A outra listagem gravou um case no mesmo slug entre o PUT da listagem e o DELETE.
    const other = { ...showcaseCase, category: 'trabalhos' as const, title: 'Da outra aba' };
    const store: Store = new Map([[caseKey, JSON.stringify(other)]]);
    const res = await deleteCase(store, await documentVersion(showcaseCase));
    assert.equal(res.status, 409);
    assert.equal((await readJson(res)).error, STALE_DOCUMENT_ERROR);
    assert.equal(JSON.parse(store.get(caseKey) ?? '').title, 'Da outra aba');
  });

  it('recusa "none" quando o documento existe', async () => {
    const store: Store = new Map([[caseKey, JSON.stringify(showcaseCase)]]);
    assert.equal((await deleteCase(store, 'none')).status, 409);
    assert.equal(store.has(caseKey), true);
  });

  it('documento que já saiu do bucket: responde 200 sem apagar nada', async () => {
    const store: Store = new Map();
    const res = await deleteCase(store, await documentVersion(showcaseCase));
    assert.equal(res.status, 200);
    assert.equal((await readJson(res)).deleted, false);
  });

  it('sem o header da versão base: recusa (falha fechada) e não apaga', async () => {
    const store: Store = new Map([[caseKey, JSON.stringify(showcaseCase)]]);
    const res = await deleteCase(store);
    assert.equal(res.status, 428);
    assert.equal(store.has(caseKey), true);
  });
});

describe('PUT site.json confere os limites de layout do admin (#636)', () => {
  const siteKey = 'catalogs/site.json';
  const fixture = () =>
    JSON.parse(
      readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
    );
  const putSite = async (site: unknown) => {
    const store: Store = new Map();
    const res = await onSitePut({
      request: new Request('https://admin.test/api/config/site', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(site),
      }),
      env: { R2_BUCKET: memoryBucket(store) },
    });
    return { status: res.status, error: (await readJson(res)).error, stored: store.has(siteKey) };
  };
  const withClients = (count: number) => {
    const site = fixture();
    site.about.clients = Array.from({ length: count }, (_, i) => `Cliente ${i + 1}`);
    return site;
  };
  /** O fixture tem 4 contatos fixos (e-mail e 3 Instagrams): `count` contatos no total. */
  const withContacts = (count: number) => {
    const site = fixture();
    site.contact.sites = Array.from({ length: count - 4 }, (_, i) => ({
      label: `Site ${i + 1}`,
      url: `https://example.com/${i + 1}`,
    }));
    return site;
  };

  it(`clientes: ${ABOUT_CLIENTS_MAX} grava; ${ABOUT_CLIENTS_MAX + 1} é recusado com a frase do admin (#596, #625)`, async () => {
    assert.equal((await putSite(withClients(ABOUT_CLIENTS_MAX))).status, 200);
    const refused = await putSite(withClients(ABOUT_CLIENTS_MAX + 1));
    assert.equal(refused.status, 400);
    assert.equal(refused.stored, false);
    assert.equal(
      refused.error,
      `No máximo ${ABOUT_CLIENTS_MAX} clientes: mais que isso não cabe na página Sobre.`
    );
  });

  it(`contatos: ${CONTACT_LINKS_MAX} grava; ${CONTACT_LINKS_MAX + 1} é recusado`, async () => {
    assert.equal((await putSite(withContacts(CONTACT_LINKS_MAX))).status, 200);
    const refused = await putSite(withContacts(CONTACT_LINKS_MAX + 1));
    assert.equal(refused.status, 400);
    assert.equal(refused.stored, false);
    assert.equal(
      refused.error,
      `No máximo ${CONTACT_LINKS_MAX} contatos, somando Instagrams, sites e e-mail: mais que isso não cabe na página Contato.`
    );
  });

  it(`rótulo de site: ${CONTACT_SITE_LABEL_MAX} caracteres grava; mais é recusado`, async () => {
    const site = withContacts(6);
    site.contact.sites[1].label = 'W'.repeat(CONTACT_SITE_LABEL_MAX);
    assert.equal((await putSite(site)).status, 200);
    site.contact.sites[1].label = 'W'.repeat(CONTACT_SITE_LABEL_MAX + 1);
    const refused = await putSite(site);
    assert.equal(refused.status, 400);
    assert.equal(refused.stored, false);
    assert.equal(
      refused.error,
      `O rótulo do site 2 passa de ${CONTACT_SITE_LABEL_MAX} caracteres: mais que isso não cabe na página Contato.`
    );
  });

  it('rótulo de Instagram ou e-mail (PT ou EN) acima do limite é recusado', async () => {
    const site = fixture();
    site.contact.studioInstagramLabel = {
      pt: '@s2studio',
      en: 'W'.repeat(CONTACT_SITE_LABEL_MAX + 1),
    };
    const refused = await putSite(site);
    assert.equal(refused.status, 400);
    assert.equal(
      refused.error,
      `O rótulo de “Instagram do estúdio” passa de ${CONTACT_SITE_LABEL_MAX} caracteres: mais que isso não cabe na página Contato.`
    );
  });

  it('um PUT com mais de um problema mostra todos juntos (cor e layout)', async () => {
    const site = withContacts(CONTACT_LINKS_MAX + 1);
    site.colors = { branding: '#6e6e6e' };
    const refused = await putSite(site);
    assert.equal(refused.status, 400);
    assert.equal(
      refused.error,
      `A cor de “Branding” tem contraste abaixo de 4,5:1 com a letra preta. No máximo ${CONTACT_LINKS_MAX} contatos, somando Instagrams, sites e e-mail: mais que isso não cabe na página Contato.`
    );
  });

  it('a leitura continua aceitando um site.json antigo acima dos limites de contato (#475)', async () => {
    const old = withContacts(9);
    old.contact.sites[0].label = 'W'.repeat(CONTACT_SITE_LABEL_MAX + 5);
    const store: Store = new Map([[siteKey, JSON.stringify(old)]]);
    const res = await onSiteGet({ env: { R2_BUCKET: memoryBucket(store) } });
    assert.equal(res.status, 200);
    assert.equal(((await readJson(res)).contact as { sites: unknown[] }).sites.length, 5);
    // O mesmo parse que o site usa ao ler o banco.
    assert.doesNotThrow(() => parseSiteConfig(old));
  });

  it(`a leitura recusa um site.json com mais de ${ABOUT_CLIENTS_MAX} clientes, como o site (#625)`, async () => {
    const old = withClients(ABOUT_CLIENTS_MAX + 1);
    const store: Store = new Map([[siteKey, JSON.stringify(old)]]);
    const res = await onSiteGet({ env: { R2_BUCKET: memoryBucket(store) } });
    assert.equal(res.status, 500);
    assert.throws(() => parseSiteConfig(old));
  });
});
