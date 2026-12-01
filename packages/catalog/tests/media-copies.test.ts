import { describe, expect, it } from 'vitest';
import {
  listArchiveEntries,
  listColagensEntries,
  mediaObjectKeys,
  migrateColagensBackground,
  parseArchiveManifest,
  parseColagensManifest,
} from '../src/index';
import { planArchive, planColagens } from '../src/ingest';

/** Cópias menores das peças do Acervo e das colagens (#696): campo opcional e aditivo. */

const BASE = 'https://media.test';
const ARCHIVE_COPIES = [
  { width: 640, key: 'archive/copias/flor-640.webp' },
  { width: 320, key: 'archive/copias/flor-320.webp' },
];
const AUX_COPIES = [{ width: 480, key: 'archive/copias/flor-aux-480.webp' }];
const COLAGENS_COPIES = [{ width: 200, key: 'colagens/copias/ceu-200.webp' }];

function archive(copies?: unknown, auxCopies?: unknown) {
  return {
    version: 1,
    catalog: 'archive',
    order: ['flor'],
    items: {
      flor: {
        id: 'flor',
        key: 'archive/flor',
        title: 'Flor',
        date: '2026',
        width: 1080,
        height: 1350,
        ext: 'png',
        ...(copies === undefined ? {} : { copies }),
        images: [
          {
            key: 'archive/flor-aux',
            width: 900,
            height: 600,
            ext: 'jpg',
            formats: ['webp'],
            ...(auxCopies === undefined ? {} : { copies: auxCopies }),
          },
        ],
      },
    },
  };
}

function colagens(copies?: unknown) {
  return {
    version: 1,
    catalog: 'colagens',
    order: ['ceu'],
    items: {
      ceu: {
        id: 'ceu',
        key: 'colagens/ceu',
        title: 'Céu',
        width: 1080,
        height: 1080,
        ext: 'png',
        ...(copies === undefined ? {} : { copies }),
      },
    },
  };
}

describe('esquema das cópias menores (#696)', () => {
  it('aceita as cópias da principal, da auxiliar e da colagem, e as devolve como vieram', () => {
    const parsed = parseArchiveManifest(archive(ARCHIVE_COPIES, AUX_COPIES));
    expect(parsed.items.flor?.copies).toEqual(ARCHIVE_COPIES);
    expect(parsed.items.flor?.images?.[0]?.copies).toEqual(AUX_COPIES);
    expect(parseColagensManifest(colagens(COLAGENS_COPIES)).items.ceu?.copies).toEqual(
      COLAGENS_COPIES
    );
  });

  it('sem o campo, o documento sai como entrou', () => {
    expect(parseArchiveManifest(archive())).toEqual(archive());
    expect(parseColagensManifest(colagens())).toEqual(colagens());
  });

  const copy = (key: unknown, width: unknown = 320) => [{ width, key }];
  const BAD: [string, (prefix: string, other: string) => unknown][] = [
    ['o prefixo da outra lista', (_prefix, other) => copy(`${other}/flor-320.webp`)],
    ['um prefixo que não é de mídia', () => copy('catalogs/flor-320.webp')],
    ['a URL absoluta', () => copy('https://x.example/archive/flor-320.webp')],
    ['a URL sem protocolo', () => copy('//x.example/archive/flor-320.webp')],
    ['a travessia', (prefix) => copy(`${prefix}/../catalogs/flor.webp`)],
    ['a vírgula (outro candidato do srcset)', (prefix) => copy(`${prefix}/a,b.webp`)],
    ['o espaço (o separador do srcset)', (prefix) => copy(`${prefix}/a 1w.webp`)],
    ['outro formato', (prefix) => copy(`${prefix}/flor-320.png`)],
    ['a key sem extensão', (prefix) => copy(`${prefix}/flor-320`)],
    ['a key vazia', () => copy('')],
    ['a largura repetida', (p) => [...copy(`${p}/a.webp`), ...copy(`${p}/b.webp`)]],
    ['a largura zero', (prefix) => copy(`${prefix}/a.webp`, 0)],
    ['a largura quebrada', (prefix) => copy(`${prefix}/a.webp`, 320.5)],
    ['a largura em texto', (prefix) => copy(`${prefix}/a.webp`, '320')],
    ['a cópia sem largura', (prefix) => [{ key: `${prefix}/a.webp` }]],
  ];
  for (const [label, build] of BAD) {
    it(`recusa ${label}, na principal, na auxiliar e na colagem`, () => {
      const archiveCopies = build('archive', 'colagens');
      expect(() => parseArchiveManifest(archive(archiveCopies))).toThrow(/copies/);
      expect(() => parseArchiveManifest(archive(undefined, archiveCopies))).toThrow(/copies/);
      expect(() => parseColagensManifest(colagens(build('colagens', 'archive')))).toThrow(/copies/);
    });
  }
});

describe('o site lê as cópias (#696)', () => {
  it('cada peça sai com a URL e a largura de cada cópia; sem o campo, com a lista vazia', () => {
    const [entry] = listArchiveEntries(parseArchiveManifest(archive(ARCHIVE_COPIES)), BASE);
    expect(entry?.copies).toEqual([
      { src: `${BASE}/archive/copias/flor-640.webp`, width: 640 },
      { src: `${BASE}/archive/copias/flor-320.webp`, width: 320 },
    ]);
    const [piece] = listColagensEntries(parseColagensManifest(colagens(COLAGENS_COPIES)), BASE);
    expect(piece?.copies).toEqual([{ src: `${BASE}/colagens/copias/ceu-200.webp`, width: 200 }]);
    expect(listArchiveEntries(parseArchiveManifest(archive()), BASE)[0]?.copies).toEqual([]);
    expect(listColagensEntries(parseColagensManifest(colagens()), BASE)[0]?.copies).toEqual([]);
  });
});

describe('conferência de mídia com cópias (#696)', () => {
  it('toda cópia citada é mídia em uso: principal, auxiliar, colagem e fundo antigo', () => {
    const background = {
      key: 'colagens/fundo',
      title: 'Fundo',
      width: 10,
      height: 10,
      copies: [{ width: 5, key: 'colagens/copias/fundo-5.webp' }],
    };
    const withBackground = parseColagensManifest({ ...colagens(COLAGENS_COPIES), background });
    const keys = mediaObjectKeys({
      archive: parseArchiveManifest(archive(ARCHIVE_COPIES, AUX_COPIES)),
      colagens: withBackground,
    });
    for (const { key } of [
      ...ARCHIVE_COPIES,
      ...AUX_COPIES,
      ...COLAGENS_COPIES,
      ...background.copies,
    ]) {
      expect(keys).toContain(key);
    }
    expect(keys).not.toContain('archive/copias/orfa-320.webp');
    // O fundo antigo vira peça com as cópias dele (#34).
    expect(migrateColagensBackground(withBackground).items.fundo?.copies).toEqual(
      background.copies
    );
  });

  it('o ingest larga as cópias da peça que a pasta regrava e as põe no que o prune apaga', () => {
    const archivePlan = planArchive({
      files: [{ relPath: 'flor.png', fileName: 'flor.png', width: 1080, height: 1350 }],
      previous: parseArchiveManifest(archive(ARCHIVE_COPIES, AUX_COPIES)),
    });
    expect(archivePlan.manifest.items.flor?.copies).toBeUndefined();
    // A auxiliar só existe no admin: fica, com as cópias dela.
    expect(archivePlan.manifest.items.flor?.images?.[0]?.copies).toEqual(AUX_COPIES);
    expect(archivePlan.droppedKeys.sort()).toEqual(ARCHIVE_COPIES.map(({ key }) => key).sort());

    const colagensPlan = planColagens({
      files: [{ relPath: 'ceu.png', fileName: 'ceu.png', width: 1080, height: 1080 }],
      previous: parseColagensManifest(colagens(COLAGENS_COPIES)),
    });
    expect(colagensPlan.manifest.items.ceu?.copies).toBeUndefined();
    expect(colagensPlan.droppedKeys).toEqual(['colagens/copias/ceu-200.webp']);
  });

  it('o ingest em merge mantém as cópias da peça que só o R2 tem', () => {
    const archivePlan = planArchive({
      files: [],
      mode: 'merge',
      previous: parseArchiveManifest(archive(ARCHIVE_COPIES)),
    });
    expect(archivePlan.manifest.items.flor?.copies).toEqual(ARCHIVE_COPIES);
    expect(archivePlan.droppedKeys).toEqual([]);
    const colagensPlan = planColagens({
      files: [],
      mode: 'merge',
      previous: parseColagensManifest(colagens(COLAGENS_COPIES)),
    });
    expect(colagensPlan.manifest.items.ceu?.copies).toEqual(COLAGENS_COPIES);
    expect(colagensPlan.droppedKeys).toEqual([]);
  });

  it('a peça que sai do catálogo leva as cópias dela', () => {
    const outra = [{ relPath: 'outra.png', fileName: 'outra.png', width: 10, height: 10 }];
    const archivePlan = planArchive({
      files: outra,
      previous: parseArchiveManifest(archive(ARCHIVE_COPIES, AUX_COPIES)),
    });
    for (const { key } of [...ARCHIVE_COPIES, ...AUX_COPIES]) {
      expect(archivePlan.droppedKeys).toContain(key);
    }
    const colagensPlan = planColagens({
      files: outra,
      previous: parseColagensManifest(colagens(COLAGENS_COPIES)),
    });
    expect(colagensPlan.droppedKeys).toContain('colagens/copias/ceu-200.webp');
  });
});
