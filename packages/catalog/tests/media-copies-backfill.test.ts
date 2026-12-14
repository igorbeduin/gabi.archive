import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  COPY_WIDTHS,
  type CopyBucket,
  type CopyReport,
  copyExistingMedia,
  copyWidths,
} from '../scripts/lib/copies.ts';
import {
  isCopyKeyOf,
  mediaObjectKeys,
  parseArchiveManifest,
  parseColagensManifest,
} from '../src/index';

/**
 * Cópia única das mídias existentes (#698), com origem e destino falsos: o "R2" é um bucket em
 * memória com os documentos do fixture (só como ponto de partida do banco, nunca como fonte de
 * gravação) e imagens geradas aqui. Prova a simulação por padrão, só chaves novas, a segunda
 * execução sem regravar, a colisão pulada, a retomada sem duplicar, a edição concorrente preservada e
 * o documento final no esquema e no `db:check`.
 */

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE_DB = path.join(PACKAGE_DIR, 'db');
const ARCHIVE_DOC = 'archive.manifest.json';
const COLAGENS_DOC = 'colagens.manifest.json';

/** Codificar as cópias com o sharp passa dos 5 s padrão sob carga. */
const TIMEOUT = 60_000;

let flor: Buffer;
let pequena: Buffer;
let ceu: Buffer;
let fundo: Buffer;
let auxiliar: Buffer;

beforeAll(async () => {
  const solid = (width: number, height: number, alpha: number) =>
    sharp({
      create: { width, height, channels: 4, background: { r: 200, g: 40, b: 90, alpha } },
    });
  flor = await solid(1200, 900, 1).jpeg().toBuffer();
  pequena = await solid(300, 200, 1).jpeg().toBuffer();
  auxiliar = await solid(1000, 800, 1).jpeg().toBuffer();
  // Colagens com transparência: a cópia tem de guardá-la.
  ceu = await solid(800, 600, 0.5).png().toBuffer();
  fundo = await solid(400, 300, 0.5).png().toBuffer();
});

function archiveManifest() {
  const item = (id: string, key: string, width: number, extra: object = {}) => ({
    id,
    key,
    title: id,
    date: '2026',
    width,
    height: Math.round(width * 0.75),
    ext: 'jpg',
    ...extra,
  });
  return {
    version: 1,
    catalog: 'archive',
    order: ['flor', 'pequena', 'coracao', 'filme'],
    items: {
      flor: item('flor', 'archive/flor', 1200, {
        campoDesconhecido: 'fica no documento',
        images: [{ key: 'archive/flor-aux', width: 1000, height: 800, ext: 'jpg' }],
      }),
      pequena: item('pequena', 'archive/pequena', 300),
      coracao: item('coracao', 'archive/coração', 1200),
      // Vídeo (#814): a key é o objeto, sem `ext`; cópia menor é só de imagem.
      filme: {
        id: 'filme',
        key: 'archive/filme-abc.mp4',
        title: 'filme',
        date: '2026',
        width: 1080,
        height: 1350,
      },
    },
  };
}

function colagensManifest() {
  return {
    version: 1,
    catalog: 'colagens',
    order: ['ceu'],
    items: {
      ceu: { id: 'ceu', key: 'colagens/ceu', title: 'Céu', width: 800, height: 600, ext: 'png' },
    },
    background: { key: 'colagens/fundo', title: 'Fundo', width: 400, height: 300, ext: 'png' },
  };
}

/** Todo documento do fixture, relativo a `catalogs/`, como texto. */
function fixtureDocuments(): Map<string, string> {
  const docs = new Map<string, string>();
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), `${prefix}${entry.name}/`);
      } else if (entry.name.endsWith('.json')) {
        docs.set(`${prefix}${entry.name}`, readFileSync(path.join(dir, entry.name), 'utf8'));
      }
    }
  };
  walk(FIXTURE_DB, '');
  return docs;
}

type FakeBucket = CopyBucket & {
  docs: Map<string, string>;
  objects: Map<string, Uint8Array>;
  puts: string[];
  documentWrites: string[];
  /** Falha todo `putObject` depois de tantos (a execução "cai" no meio). */
  failPutsAfter?: number;
  /** Falha toda gravação de documento (a execução cai antes do documento). */
  failDocuments?: boolean;
  /** Chamado a cada leitura de documento, depois de ler (a "outra aba" do admin). */
  onRead?: (documentPath: string) => void;
};

function fakeBucket(): FakeBucket {
  const docs = fixtureDocuments();
  docs.set(ARCHIVE_DOC, `${JSON.stringify(archiveManifest(), null, 2)}\n`);
  docs.set(COLAGENS_DOC, `${JSON.stringify(colagensManifest(), null, 2)}\n`);
  const objects = new Map<string, Uint8Array>([
    ['archive/flor.jpg', flor],
    ['archive/pequena.jpg', pequena],
    ['archive/coração.jpg', flor],
    ['archive/flor-aux.jpg', auxiliar],
    ['archive/filme-abc.mp4', new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])],
    ['colagens/ceu.png', ceu],
    ['colagens/fundo.png', fundo],
  ]);
  const bucket: FakeBucket = {
    docs,
    objects,
    puts: [],
    documentWrites: [],
    async readDocument(documentPath) {
      const text = docs.get(documentPath) ?? null;
      bucket.onRead?.(documentPath);
      return text;
    },
    async writeDocument(documentPath, text) {
      if (bucket.failDocuments) {
        throw new Error('interrompido antes do documento');
      }
      bucket.documentWrites.push(documentPath);
      docs.set(documentPath, text);
    },
    async readObject(key) {
      return objects.get(key) ?? null;
    },
    async hasObject(key) {
      return objects.has(key);
    },
    async putObject(key, body) {
      if (bucket.failPutsAfter !== undefined && bucket.puts.length >= bucket.failPutsAfter) {
        throw new Error('interrompido');
      }
      bucket.puts.push(key);
      objects.set(key, new Uint8Array(body));
    },
  };
  return bucket;
}

const json = (bucket: FakeBucket, documentPath: string) =>
  JSON.parse(bucket.docs.get(documentPath) ?? 'null');

/** Toda chave de cópia que os documentos citam. */
function citedCopies(bucket: FakeBucket): string[] {
  const archive = json(bucket, ARCHIVE_DOC);
  const colagens = json(bucket, COLAGENS_DOC);
  const pieces = [
    ...Object.values(archive.items),
    ...Object.values(colagens.items),
    colagens.background,
  ] as { copies?: { key: string }[] }[];
  return pieces.flatMap((piece) => (piece.copies ?? []).map((copy) => copy.key)).sort();
}

/** Os objetos de cópia (`-<largura>w-<versão>.webp`) que o bucket tem. */
function copyObjects(bucket: FakeBucket): string[] {
  return [...bucket.objects.keys()].filter((key) => /-\d+w-[a-z0-9]+\.webp$/.test(key)).sort();
}

const run = (bucket: FakeBucket, push: boolean): Promise<CopyReport> =>
  copyExistingMedia(bucket, { push });

describe('db:copies, cópia única das mídias existentes (#698)', { timeout: TIMEOUT }, () => {
  it('sem --push, nada é gravado, e o relatório diz o que seria feito', async () => {
    const bucket = fakeBucket();
    const docsBefore = new Map(bucket.docs);
    const report = await run(bucket, false);

    expect(bucket.puts).toEqual([]);
    expect(bucket.documentWrites).toEqual([]);
    expect(bucket.docs).toEqual(docsBefore);
    expect(report.written).toBe(0);
    expect(report.documents).toEqual([]);
    expect(report.done.map((piece) => `${piece.catalog}/${piece.id}`).sort()).toEqual([
      'archive/flor',
      'colagens/background',
      'colagens/ceu',
    ]);
    expect(report.bytes).toBeGreaterThan(0);
  });

  it('com --push, grava só chaves novas, do original, e o documento com `copies`', async () => {
    const bucket = fakeBucket();
    const before = new Map(bucket.objects);
    const report = await run(bucket, true);

    // Só chaves que não existiam; nenhum objeto antigo (original) foi regravado.
    expect(bucket.puts.length).toBeGreaterThan(0);
    for (const key of bucket.puts) {
      expect(before.has(key), key).toBe(false);
    }
    for (const [key, body] of before) {
      expect(bucket.objects.get(key), key).toBe(body);
    }
    expect(new Set(bucket.puts).size).toBe(bucket.puts.length);
    expect(report.written).toBe(bucket.puts.length);
    expect(report.failed).toEqual([]);

    const archive = parseArchiveManifest(json(bucket, ARCHIVE_DOC));
    const flor = archive.items.flor;
    // Larguras do comentário de 02/12 da #697, só as menores que o original (1200 px).
    expect(flor.copies?.map((copy) => copy.width)).toEqual([480, 720, 1080]);
    for (const copy of flor.copies ?? []) {
      expect(isCopyKeyOf('archive/flor', copy)).toBe(true);
      const meta = await sharp(bucket.objects.get(copy.key)).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.width).toBe(copy.width);
    }
    // As auxiliares não ganham cópia (o site não as usa); o campo desconhecido fica.
    expect(flor.images?.[0].copies).toBeUndefined();
    expect(json(bucket, ARCHIVE_DOC).items.flor.campoDesconhecido).toBe('fica no documento');
    // Original menor que a menor cópia e key que não admite cópia: puladas, com o motivo.
    expect(archive.items.pequena.copies).toBeUndefined();
    expect(archive.items.coracao.copies).toBeUndefined();
    const reasons = Object.fromEntries(report.skipped.map((entry) => [entry.id, entry.reason]));
    expect(reasons.pequena).toMatch(/nenhuma cópia fica 10% menor/);
    expect(reasons.coracao).toMatch(/não admite cópia/);
    expect(archive.items.filme.copies).toBeUndefined();
    expect(reasons.filme).toBe('vídeo não tem cópia');

    const colagens = parseColagensManifest(json(bucket, COLAGENS_DOC));
    expect(colagens.items.ceu.copies?.map((copy) => copy.width)).toEqual([120, 200, 360, 720]);
    expect(colagens.background?.copies?.map((copy) => copy.width)).toEqual([120, 200, 360]);
    for (const copy of [
      ...(colagens.items.ceu.copies ?? []),
      ...(colagens.background?.copies ?? []),
    ]) {
      const meta = await sharp(bucket.objects.get(copy.key)).metadata();
      expect(meta.hasAlpha, copy.key).toBe(true);
    }
    expect(citedCopies(bucket)).toEqual(copyObjects(bucket));
    expect(COPY_WIDTHS.archive[0]).toBeGreaterThan(408);
  });

  it('a segunda execução não regrava nada', async () => {
    const bucket = fakeBucket();
    await run(bucket, true);
    const docs = new Map(bucket.docs);
    const objects = new Map(bucket.objects);
    bucket.puts.length = 0;
    bucket.documentWrites.length = 0;

    const second = await run(bucket, true);
    expect(bucket.puts).toEqual([]);
    expect(bucket.documentWrites).toEqual([]);
    expect(bucket.docs).toEqual(docs);
    expect(bucket.objects).toEqual(objects);
    expect(second.done).toEqual([]);
    expect(second.skipped.filter((entry) => entry.reason === 'já tem cópias')).toHaveLength(3);
  });

  it('chave que já existe no bucket com outro conteúdo é colisão: a peça é pulada inteira', async () => {
    const probe = await run(fakeBucket(), false);
    const planned = probe.done.find((piece) => piece.id === 'flor')?.copies ?? [];
    const taken = planned[1].key;

    const bucket = fakeBucket();
    const foreign = new Uint8Array([1, 2, 3]);
    bucket.objects.set(taken, foreign);
    const report = await run(bucket, true);

    expect(bucket.objects.get(taken)).toBe(foreign);
    expect(bucket.puts.filter((key) => key.startsWith('archive/flor-'))).toEqual([]);
    expect(json(bucket, ARCHIVE_DOC).items.flor.copies).toBeUndefined();
    expect(report.skipped.find((entry) => entry.id === 'flor')?.reason).toMatch(
      /colisão: .* já existe no bucket/
    );
    // As outras peças seguem.
    expect(json(bucket, COLAGENS_DOC).items.ceu.copies).toHaveLength(4);
  });

  it('chave que já está em mediaObjectKeys do banco é colisão: a peça é pulada', async () => {
    const probe = await run(fakeBucket(), false);
    const planned = probe.done.find((piece) => piece.id === 'flor')?.copies ?? [];
    // Uma peça cujo derivado WebP é exatamente a chave da cópia de 480 px da flor (ADR 010).
    const stem = planned[0].key.replace(/\.webp$/, '');

    const bucket = fakeBucket();
    const archive = archiveManifest() as ReturnType<typeof archiveManifest> & {
      items: Record<string, unknown>;
    };
    archive.order.push('vizinha');
    archive.items.vizinha = {
      id: 'vizinha',
      key: stem,
      title: 'vizinha',
      date: '2026',
      width: 300,
      height: 200,
      ext: 'jpg',
    };
    bucket.docs.set(ARCHIVE_DOC, JSON.stringify(archive));
    bucket.objects.set(`${stem}.jpg`, pequena);
    const report = await run(bucket, true);

    expect(bucket.puts.filter((key) => key.startsWith('archive/flor-'))).toEqual([]);
    expect(json(bucket, ARCHIVE_DOC).items.flor.copies).toBeUndefined();
    expect(report.skipped.find((entry) => entry.id === 'flor')?.reason).toMatch(
      /colisão: .* já é usada no banco/
    );
  });

  it('uma execução que cai no meio dos envios retoma sem duplicar nem deixar órfã', async () => {
    const bucket = fakeBucket();
    bucket.failPutsAfter = 2;
    const first = await run(bucket, true);
    expect(first.failed.length).toBeGreaterThan(0);
    const firstPuts = [...bucket.puts];

    bucket.failPutsAfter = undefined;
    const second = await run(bucket, true);
    expect(second.failed).toEqual([]);

    // Cada chave foi gravada uma vez só, somando as duas execuções.
    const all = [...firstPuts, ...bucket.puts.slice(firstPuts.length)];
    expect(new Set(all).size).toBe(all.length);
    // Toda cópia no bucket é citada pelo banco, e toda citada existe.
    expect(copyObjects(bucket)).toEqual(citedCopies(bucket));
    expect(citedCopies(bucket)).toHaveLength(3 + 4 + 3);
  });

  it('uma execução que cai antes do documento retoma aproveitando as cópias já gravadas', async () => {
    const bucket = fakeBucket();
    bucket.failDocuments = true;
    const first = await run(bucket, true);
    const firstPuts = [...bucket.puts];
    expect(firstPuts.length).toBeGreaterThan(0);
    expect(json(bucket, ARCHIVE_DOC).items.flor.copies).toBeUndefined();
    // O relatório parcial sai mesmo assim: os dois documentos falharam, e o segundo catálogo rodou.
    expect(first.failed.map((entry) => entry.id)).toEqual([
      '(documento archive)',
      '(documento colagens)',
    ]);
    expect(first.failed[0].error).toMatch(/interrompido antes do documento/);
    expect(first.written).toBe(firstPuts.length);
    expect(firstPuts.some((key) => key.startsWith('colagens/'))).toBe(true);
    expect(first.done).toEqual([]);

    bucket.failDocuments = false;
    const second = await run(bucket, true);
    // Nada regravado: as cópias da primeira execução têm os mesmos bytes e a mesma chave.
    const secondPuts = bucket.puts.slice(firstPuts.length);
    for (const key of firstPuts) {
      expect(secondPuts, key).not.toContain(key);
    }
    expect(new Set(bucket.puts).size).toBe(bucket.puts.length);
    expect(second.reusedBytes).toBeGreaterThan(0);
    expect(copyObjects(bucket)).toEqual(citedCopies(bucket));
  });

  it('não sobrescreve uma edição concorrente do documento (outra aba do admin)', async () => {
    const bucket = fakeBucket();
    let edited = false;
    bucket.onRead = (documentPath) => {
      // Logo depois de o script ler o documento para gravá-lo, o admin salva um título novo.
      if (documentPath === ARCHIVE_DOC && bucket.puts.length > 0 && !edited) {
        edited = true;
        const doc = json(bucket, ARCHIVE_DOC);
        doc.items.pequena.title = 'Título salvo no admin';
        bucket.docs.set(ARCHIVE_DOC, `${JSON.stringify(doc, null, 2)}\n`);
      }
    };
    await run(bucket, true);

    expect(edited).toBe(true);
    const archive = json(bucket, ARCHIVE_DOC);
    expect(archive.items.pequena.title).toBe('Título salvo no admin');
    expect(archive.items.flor.copies).toHaveLength(3);
  });

  it('peça trocada no admin durante a execução fica sem as cópias da imagem antiga', async () => {
    const bucket = fakeBucket();
    let edited = false;
    bucket.onRead = (documentPath) => {
      if (documentPath === ARCHIVE_DOC && bucket.puts.length > 0 && !edited) {
        edited = true;
        const doc = json(bucket, ARCHIVE_DOC);
        doc.items.flor.key = 'archive/flor-nova';
        bucket.docs.set(ARCHIVE_DOC, `${JSON.stringify(doc, null, 2)}\n`);
      }
    };
    const report = await run(bucket, true);

    expect(json(bucket, ARCHIVE_DOC).items.flor.copies).toBeUndefined();
    expect(report.skipped.find((entry) => entry.id === 'flor')?.reason).toMatch(/mudou/);
  });

  it('a escada segue em degraus de 1,5× até 90% do original', () => {
    expect(copyWidths('archive', 4000)).toEqual([480, 720, 1080, 1620, 2430]);
    expect(copyWidths('archive', 2700)).toEqual([480, 720, 1080, 1620, 2430]);
    expect(copyWidths('archive', 6000)).toEqual([480, 720, 1080, 1620, 2430, 3645]);
    // 480 fica a menos de 10% de 500: nenhuma cópia.
    expect(copyWidths('archive', 500)).toEqual([]);
    expect(copyWidths('colagens', 400)).toEqual([120, 200, 360]);
  });

  it('relata a maior largura de original encontrada', async () => {
    const report = await run(fakeBucket(), false);
    expect(report.maxOriginalWidth).toBe(1200);
  });

  it('orientação EXIF 6: a largura e as cópias saem nos eixos certos', async () => {
    const bucket = fakeBucket();
    // 1200 × 900 gravado deitado, com o EXIF mandando girar: na tela, 900 × 1200.
    bucket.objects.set(
      'archive/flor.jpg',
      await sharp(flor).withMetadata({ orientation: 6 }).toBuffer()
    );
    const doc = archiveManifest();
    doc.items.flor.width = 900;
    doc.items.flor.height = 1200;
    bucket.docs.set(ARCHIVE_DOC, JSON.stringify(doc));
    await run(bucket, true);

    const copies = json(bucket, ARCHIVE_DOC).items.flor.copies as { width: number; key: string }[];
    expect(copies.map((copy) => copy.width)).toEqual([480, 720]);
    const meta = await sharp(bucket.objects.get(copies[0].key)).metadata();
    expect([meta.width, meta.height]).toEqual([480, 640]);
  });

  it('largura do documento menor que a do arquivo: as cópias param na do documento', async () => {
    const bucket = fakeBucket();
    const doc = archiveManifest();
    doc.items.flor.width = 800;
    doc.items.flor.height = 600;
    bucket.docs.set(ARCHIVE_DOC, JSON.stringify(doc));
    await run(bucket, true);
    const copies = json(bucket, ARCHIVE_DOC).items.flor.copies as { width: number }[];
    expect(copies.map((copy) => copy.width)).toEqual([480, 720]);
  });

  it('original truncado vai para falhas, sem cópia', async () => {
    const bucket = fakeBucket();
    bucket.objects.set('archive/flor.jpg', flor.subarray(0, Math.floor(flor.length / 2)));
    const report = await run(bucket, true);
    expect(report.failed.map((entry) => entry.id)).toContain('flor');
    expect(bucket.puts.filter((key) => key.startsWith('archive/flor-'))).toEqual([]);
    expect(json(bucket, ARCHIVE_DOC).items.flor.copies).toBeUndefined();
  });

  it('duas peças com a mesma imagem: a chave fica com uma só, e a outra é pulada', async () => {
    const bucket = fakeBucket();
    const doc = archiveManifest() as ReturnType<typeof archiveManifest> & {
      items: Record<string, unknown>;
    };
    doc.order.push('gemea');
    doc.items.gemea = { ...doc.items.flor, id: 'gemea', images: undefined };
    bucket.docs.set(ARCHIVE_DOC, JSON.stringify(doc));
    const report = await run(bucket, true);

    const archive = json(bucket, ARCHIVE_DOC);
    const withCopies = ['flor', 'gemea'].filter((id) => archive.items[id].copies);
    expect(withCopies).toHaveLength(1);
    const other = withCopies[0] === 'flor' ? 'gemea' : 'flor';
    expect(report.skipped.find((entry) => entry.id === other)?.reason).toMatch(
      /já é de outra peça nesta execução/
    );
    expect(new Set(bucket.puts).size).toBe(bucket.puts.length);
  });

  it('documento que muda a cada leitura esgota as tentativas: falha no relatório e nada no documento', async () => {
    const bucket = fakeBucket();
    let edits = 0;
    bucket.onRead = (documentPath) => {
      if (documentPath === ARCHIVE_DOC && bucket.puts.length > 0) {
        edits += 1;
        const doc = json(bucket, ARCHIVE_DOC);
        doc.items.pequena.title = `Save ${edits}`;
        bucket.docs.set(ARCHIVE_DOC, JSON.stringify(doc));
      }
    };
    const report = await run(bucket, true);

    expect(report.failed.find((entry) => entry.id === '(documento archive)')?.error).toMatch(
      /mudou 3 vezes/
    );
    expect(bucket.documentWrites).not.toContain(ARCHIVE_DOC);
    expect(json(bucket, ARCHIVE_DOC).items.flor.copies).toBeUndefined();
    // O catálogo seguinte roda mesmo assim.
    expect(json(bucket, COLAGENS_DOC).items.ceu.copies).toHaveLength(4);
  });

  it('chave que passa a ser usada no banco durante a execução: a peça fica de fora', async () => {
    const probe = await run(fakeBucket(), false);
    const stem = (probe.done.find((piece) => piece.id === 'flor')?.copies ?? [])[0].key.replace(
      /\.webp$/,
      ''
    );
    const bucket = fakeBucket();
    let edited = false;
    bucket.onRead = (documentPath) => {
      if (documentPath === ARCHIVE_DOC && bucket.puts.length > 0 && !edited) {
        edited = true;
        // O admin salva uma peça nova cujo derivado WebP é a chave da cópia de 480 px da flor.
        const doc = json(bucket, ARCHIVE_DOC);
        doc.order.push('vizinha');
        doc.items.vizinha = { ...doc.items.pequena, id: 'vizinha', key: stem };
        bucket.docs.set(ARCHIVE_DOC, JSON.stringify(doc));
      }
    };
    const report = await run(bucket, true);
    expect(json(bucket, ARCHIVE_DOC).items.flor.copies).toBeUndefined();
    expect(report.skipped.find((entry) => entry.id === 'flor')?.reason).toMatch(
      /passou a ser usada no banco/
    );
  });

  it('peça com outra largura no documento durante a execução fica de fora', async () => {
    const bucket = fakeBucket();
    let edited = false;
    bucket.onRead = (documentPath) => {
      if (documentPath === ARCHIVE_DOC && bucket.puts.length > 0 && !edited) {
        edited = true;
        const doc = json(bucket, ARCHIVE_DOC);
        doc.items.flor.width = 1100;
        bucket.docs.set(ARCHIVE_DOC, JSON.stringify(doc));
      }
    };
    await run(bucket, true);
    expect(json(bucket, ARCHIVE_DOC).items.flor.copies).toBeUndefined();
  });

  describe('o banco resultante passa no db:check', () => {
    const dirs: string[] = [];
    afterAll(() => {
      for (const dir of dirs) {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('db:check sai com 0 e o esquema aceita as cópias', async () => {
      const bucket = fakeBucket();
      await run(bucket, true);
      const dir = mkdtempSync(path.join(tmpdir(), 'gabi-db-copies-'));
      dirs.push(dir);
      cpSync(FIXTURE_DB, dir, { recursive: true });
      for (const documentPath of [ARCHIVE_DOC, COLAGENS_DOC]) {
        writeFileSync(path.join(dir, documentPath), bucket.docs.get(documentPath) ?? '');
      }
      const result = spawnSync(
        process.execPath,
        ['--experimental-strip-types', 'scripts/check.ts'],
        { cwd: PACKAGE_DIR, env: { ...process.env, GABI_DB_DIR: dir }, encoding: 'utf8' }
      );
      expect(result.stderr).not.toContain('erro:');
      expect(result.status, result.stdout + result.stderr).toBe(0);

      const keys = mediaObjectKeys({
        archive: parseArchiveManifest(json(bucket, ARCHIVE_DOC)),
        colagens: parseColagensManifest(json(bucket, COLAGENS_DOC)),
      });
      for (const key of citedCopies(bucket)) {
        expect(keys.has(key), key).toBe(true);
      }
    });
  });
});
