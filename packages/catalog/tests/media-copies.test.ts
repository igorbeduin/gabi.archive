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
import { copyKeyOf, isCopyKeyOf, MEDIA_COPY_MAX_WIDTH } from '../src/schemas';

/** Cópias menores das peças do Acervo e das colagens (#696): campo opcional e aditivo. */

const BASE = 'https://media.test';
const ARCHIVE_COPIES = [
  { width: 640, key: 'archive/flor-640w-mk1.webp' },
  { width: 320, key: 'archive/flor-320w-mk1.webp' },
];
const AUX_COPIES = [{ width: 480, key: 'archive/flor-aux-480w-mk1.webp' }];
const COLAGENS_COPIES = [{ width: 200, key: 'colagens/ceu-200w-mk1.webp' }];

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

  /** As três imagens com cópias: a principal, a auxiliar e a peça de colagem, com a key de cada uma. */
  const IMAGES = [
    {
      label: 'na principal',
      stem: 'archive/flor',
      other: 'colagens/ceu',
      parse: (c: unknown) => parseArchiveManifest(archive(c)),
    },
    {
      label: 'na auxiliar',
      stem: 'archive/flor-aux',
      other: 'colagens/ceu',
      parse: (c: unknown) => parseArchiveManifest(archive(undefined, c)),
    },
    {
      label: 'na colagem',
      stem: 'colagens/ceu',
      other: 'archive/flor',
      parse: (c: unknown) => parseColagensManifest(colagens(c)),
    },
  ];
  const copy = (key: unknown, width: unknown = 320) => [{ width, key }];
  const BAD: [string, (stem: string, other: string) => unknown][] = [
    [
      'a cópia de outra imagem do mesmo prefixo',
      (stem) => copy(`${stem.split('/')[0]}/outra-320w-mk1.webp`),
    ],
    ['a cópia de uma imagem de outro prefixo', (_stem, other) => copy(`${other}-320w-mk1.webp`)],
    ['um prefixo que não é de mídia', (stem) => copy(`catalogs/${stem}-320w-mk1.webp`)],
    ['a URL absoluta', (stem) => copy(`https://x.example/${stem}-320w-mk1.webp`)],
    ['a URL sem protocolo', (stem) => copy(`//x.example/${stem}-320w-mk1.webp`)],
    ['a travessia', (stem) => copy(`${stem}-320w-mk1/../../catalogs/x.webp`)],
    [
      'a travessia codificada',
      (stem) => copy(`${stem.split('/')[0]}/%2e%2e/catalogs/x-320w-mk1.webp`),
    ],
    ['o `%` no fim', (stem) => copy(`${stem}-320w-%2e.webp`)],
    ['a interrogação', (stem) => copy(`${stem}-320w-mk1?.webp`)],
    ['o `#`', (stem) => copy(`${stem}-320w-mk1#.webp`)],
    ['as aspas', (stem) => copy(`${stem}-320w-mk"1.webp`)],
    ['o `<` e o `>`', (stem) => copy(`${stem}-320w-<b>.webp`)],
    ['a vírgula (outro candidato do srcset)', (stem) => copy(`${stem}-320w-a,b.webp`)],
    ['o espaço (o separador do srcset)', (stem) => copy(`${stem}-320w-a 1w.webp`)],
    ['outro formato', (stem) => copy(`${stem}-320w-mk1.png`)],
    ['a key sem extensão', (stem) => copy(`${stem}-320w-mk1`)],
    ['a key sem versão', (stem) => copy(`${stem}-320w.webp`)],
    ['a largura do nome diferente da do campo', (stem) => copy(`${stem}-640w-mk1.webp`)],
    ['a versão com maiúscula ou hífen', (stem) => copy(`${stem}-320w-Mk-1.webp`)],
    ['a key vazia', () => copy('')],
    [
      'a largura repetida',
      (stem) => [...copy(`${stem}-320w-a.webp`), ...copy(`${stem}-320w-b.webp`)],
    ],
    ['a largura zero', (stem) => copy(`${stem}-0w-mk1.webp`, 0)],
    ['a largura quebrada', (stem) => copy(`${stem}-320.5w-mk1.webp`, 320.5)],
    ['a largura em texto', (stem) => copy(`${stem}-320w-mk1.webp`, '320')],
    ['a cópia sem largura', (stem) => [{ key: `${stem}-320w-mk1.webp` }]],
    [
      'a largura acima do teto (viraria 1e+21w no srcset)',
      (stem) => copy(`${stem}-1e+21w-mk1.webp`, 1e21),
    ],
    ['a largura logo acima do teto de 20000 px', (stem) => copy(`${stem}-20001w-mk1.webp`, 20_001)],
  ];
  for (const [label, build] of BAD) {
    it(`recusa ${label}, na principal, na auxiliar e na colagem`, () => {
      for (const image of IMAGES) {
        expect(() => image.parse(build(image.stem, image.other)), image.label).toThrow(/copies/);
      }
    });
  }

  it('aceita a cópia no nome da imagem, inclusive de key antiga com extensão', () => {
    for (const image of IMAGES) {
      expect(() => image.parse(copy(`${image.stem}-320w-mk1a2.webp`)), image.label).not.toThrow();
      // O teto (`MEDIA_COPY_MAX_WIDTH`) ainda vale.
      expect(
        () => image.parse(copy(`${image.stem}-20000w-mk1.webp`, 20_000)),
        image.label
      ).not.toThrow();
    }
    expect(MEDIA_COPY_MAX_WIDTH).toBe(20_000);
    expect(
      isCopyKeyOf('archive/c-x1.jpeg', { key: 'archive/c-x1-320w-mk1.webp', width: 320 })
    ).toBe(true);
    expect(isCopyKeyOf('archive/flor', { key: 'archive/flor-2-320w-mk1.webp', width: 320 })).toBe(
      false
    );
    // A key da peça passa na regra de mídia com `%`, mas a da cópia, não: só letras, dígitos e `/._-`.
    for (const stem of ['archive/%2e%2e/catalogs/x', 'archive/a"b', 'archive/a<b>']) {
      expect(isCopyKeyOf(stem, { key: `${stem}-320w-mk1.webp`, width: 320 }), stem).toBe(false);
    }
  });

  it('confere também o fundo antigo das colagens', () => {
    const background = { key: 'colagens/fundo', title: 'Fundo', width: 10, height: 10 };
    const withCopy = (key: string) =>
      parseColagensManifest({ ...colagens(), background: { ...background, copies: copy(key, 5) } });
    expect(() => withCopy('colagens/fundo-5w-mk1.webp')).not.toThrow();
    expect(() => withCopy('colagens/ceu-5w-mk1.webp')).toThrow(/copies/);
  });
});

describe('o site lê as cópias (#696)', () => {
  it('cada peça sai com a URL e a largura de cada cópia; sem o campo, com a lista vazia', () => {
    const [entry] = listArchiveEntries(parseArchiveManifest(archive(ARCHIVE_COPIES)), BASE);
    expect(entry?.copies).toEqual([
      { src: `${BASE}/archive/flor-640w-mk1.webp`, width: 640 },
      { src: `${BASE}/archive/flor-320w-mk1.webp`, width: 320 },
    ]);
    const [piece] = listColagensEntries(parseColagensManifest(colagens(COLAGENS_COPIES)), BASE);
    expect(piece?.copies).toEqual([{ src: `${BASE}/colagens/ceu-200w-mk1.webp`, width: 200 }]);
    expect(listArchiveEntries(parseArchiveManifest(archive()), BASE)[0]?.copies).toEqual([]);
    expect(listColagensEntries(parseColagensManifest(colagens()), BASE)[0]?.copies).toEqual([]);
  });

  it('de novo no site, como as fontes das Colagens: key insegura nunca vira candidato', () => {
    // Um manifesto que não passou pelo schema (o tipo não impede): a lista sai sem a key insegura.
    const raw = archive([
      { width: 320, key: 'archive/flor-320w-mk1.webp' },
      { width: 480, key: 'https://x.example/archive/flor-480w-mk1.webp' },
      { width: 640, key: 'archive/flor-640w-a,b.webp' },
    ]) as unknown as Parameters<typeof listArchiveEntries>[0];
    expect(listArchiveEntries(raw, BASE)[0]?.copies).toEqual([
      { src: `${BASE}/archive/flor-320w-mk1.webp`, width: 320 },
    ]);
  });
});

describe('conferência de mídia com cópias (#696)', () => {
  it('toda cópia citada é mídia em uso: principal, auxiliar, colagem e fundo antigo', () => {
    const background = {
      key: 'colagens/fundo',
      title: 'Fundo',
      width: 10,
      height: 10,
      copies: [{ width: 5, key: 'colagens/fundo-5w-mk1.webp' }],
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
    expect(keys).not.toContain('archive/orfa-320w-mk1.webp');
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
    expect(colagensPlan.droppedKeys).toEqual(['colagens/ceu-200w-mk1.webp']);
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
    expect(colagensPlan.droppedKeys).toContain('colagens/ceu-200w-mk1.webp');
  });
});

describe('copyKeyOf (#696)', () => {
  it('monta a chave que o esquema aceita, ida e volta, inclusive de key com extensão', () => {
    for (const [imageKey, width, version] of [
      ['archive/flor', 320, 'mk1a2'],
      ['archive/c-x1.jpeg', 480, 'e2e'],
      ['colagens/ceu', MEDIA_COPY_MAX_WIDTH, '0'],
    ] as const) {
      const key = copyKeyOf(imageKey, width, version);
      expect(isCopyKeyOf(imageKey, { key, width }), key).toBe(true);
    }
    expect(copyKeyOf('archive/c-x1.jpeg', 480, 'e2e')).toBe('archive/c-x1-480w-e2e.webp');
    expect(() =>
      parseArchiveManifest(archive([{ width: 320, key: copyKeyOf('archive/flor', 320, 'k') }]))
    ).not.toThrow();
  });

  it('recusa versão, largura e chave fora da regra, em vez de montar uma chave inválida', () => {
    for (const version of ['', 'Mk1', 'a-b', 'a.b', 'a b', 'a/b', '%2e']) {
      expect(() => copyKeyOf('archive/flor', 320, version), version).toThrow(/versão/);
    }
    for (const width of [0, -1, 320.5, MEDIA_COPY_MAX_WIDTH + 1, 1e21, Number.NaN]) {
      expect(() => copyKeyOf('archive/flor', width, 'mk1'), String(width)).toThrow(/largura/);
    }
    expect(() => copyKeyOf('archive/a"b', 320, 'mk1')).toThrow(/chave/);
  });
});
