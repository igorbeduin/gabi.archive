import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { isSrcsetSafeMediaKey } from '../src/db-paths';
import { musicPlaylistError, parseMusicPlaylist } from '../src/music-playlist';
import { MusicManifestSchema, parseMusicPlaylist as parseFromSchemas } from '../src/schemas';

/**
 * Paridade da playlist escrita à mão (#788) com o esquema zod de antes. O esquema abaixo é uma
 * cópia congelada do `MusicManifestSchema` e do `parseMusicPlaylist` de `schemas.ts` antes do #788
 * (commit c4ee7bf): ele não muda mais, e serve só de régua. Cada caso tem de ser aceito ou recusado
 * pelos dois, e, aceito, sair igual.
 */
const OldMediaKeySchema = z.string().min(1).refine(isSrcsetSafeMediaKey, {
  message:
    'key de mídia inválida: prefixo de mídia, sem URL absoluta, travessia, espaço ou vírgula',
});
const OldMusicTrackSchema = z.object({
  id: z.string().min(1),
  key: OldMediaKeySchema,
  title: z.string().min(1),
  artist: z.string().optional(),
  duration: z.number().nonnegative().optional(),
  ext: z.enum(['mp3', 'ogg']),
  credit: z.string().optional(),
});
const OldMusicManifestSchema = z.object({
  version: z.literal(1),
  catalog: z.literal('music'),
  mode: z.enum(['loop', 'shuffle', 'single']).default('loop'),
  order: z.array(z.string().min(1)),
  items: z.record(z.string(), OldMusicTrackSchema),
});

function oldParseMusicPlaylist(data: unknown) {
  const manifest = OldMusicManifestSchema.parse(data);
  for (const id of manifest.order) {
    if (!(id in manifest.items)) {
      throw new Error(`music: order references missing id "${id}"`);
    }
  }
  for (const [key, item] of Object.entries(manifest.items)) {
    if (item.id !== key) {
      throw new Error(`music: items["${key}"].id is "${item.id}" (must match key)`);
    }
  }
  return manifest;
}

/** A mensagem do primeiro problema, ou `null`. */
const problemMessage = (data: unknown) => musicPlaylistError(data)?.message ?? null;

/** O resultado de um parse: o valor, ou `'recusa'`. */
function outcome(parse: (data: unknown) => unknown, data: unknown): unknown {
  try {
    return parse(data);
  } catch {
    return 'recusa';
  }
}

const track = {
  id: 'happy-lullaby',
  key: 'music/happy-lullaby-abc.mp3',
  title: 'Happy Lullaby',
  artist: 'cynicmusic',
  duration: 39.6,
  ext: 'mp3',
  credit: 'CC0 — opengameart.org',
};

function manifest(overrides: Record<string, unknown> = {}) {
  return {
    version: 1,
    catalog: 'music',
    order: ['happy-lullaby'],
    items: { 'happy-lullaby': track },
    ...overrides,
  };
}

const withTrack = (fields: Record<string, unknown>) =>
  manifest({ items: { 'happy-lullaby': { ...track, ...fields } } });

const withoutTrackField = (field: string) => {
  const { [field]: _removed, ...rest } = track as Record<string, unknown>;
  return manifest({ items: { 'happy-lullaby': rest } });
};

const withoutField = (field: string) => {
  const { [field]: _removed, ...rest } = manifest() as Record<string, unknown>;
  return rest;
};

/** Aceitos pelo esquema de antes: os casos do `music-manifest.test.ts` e os limites. */
const ACCEPTED: [string, unknown][] = [
  ['a playlist do teste do esquema', manifest()],
  ['mode shuffle', manifest({ mode: 'shuffle' })],
  ['mode single', manifest({ mode: 'single' })],
  ['mode loop explícito', manifest({ mode: 'loop' })],
  ['playlist vazia', manifest({ order: [], items: {} })],
  ['faixa fora da ordem', manifest({ order: [] })],
  [
    'faixa só com os campos obrigatórios',
    withTrack({ artist: undefined, duration: undefined, credit: undefined }),
  ],
  ['sem artist', withoutTrackField('artist')],
  ['sem duration', withoutTrackField('duration')],
  ['sem credit', withoutTrackField('credit')],
  ['duração zero', withTrack({ duration: 0 })],
  ['duração inteira', withTrack({ duration: 180 })],
  ['ogg', withTrack({ key: 'music/happy-lullaby-abc.ogg', ext: 'ogg' })],
  ['artist e credit vazios', withTrack({ artist: '', credit: '' })],
  // O player não confere a pasta nem a extensão da key (#465), só a regra de mídia.
  ['key em outra pasta de mídia', withTrack({ key: 'archive/happy-lullaby-abc.mp3' })],
  ['key com extensão diferente de ext', withTrack({ key: 'music/happy-lullaby-abc.ogg' })],
  ['campo desconhecido no manifesto (sai)', manifest({ extra: true })],
  ['campo desconhecido na faixa (sai)', withTrack({ bpm: 120 })],
  ['ordem repetida', manifest({ order: ['happy-lullaby', 'happy-lullaby'] })],
  [
    'duas faixas',
    manifest({
      order: ['b', 'happy-lullaby'],
      items: { 'happy-lullaby': track, b: { ...track, id: 'b', key: 'music/b-1.ogg', ext: 'ogg' } },
    }),
  ],
];

/** Recusados pelo esquema de antes: vazio, campo faltando, tipo errado, key e duração inválidas. */
const REJECTED: [string, unknown][] = [
  ['undefined', undefined],
  ['null', null],
  ['texto', 'music'],
  ['número', 1],
  ['lista', []],
  ['objeto vazio', {}],
  ['sem version', withoutField('version')],
  ['version 2', manifest({ version: 2 })],
  ['version em texto', manifest({ version: '1' })],
  ['sem catalog', withoutField('catalog')],
  ['catalog de outro documento', manifest({ catalog: 'archive' })],
  ['mode desconhecido', manifest({ mode: 'radio' })],
  ['mode nulo', manifest({ mode: null })],
  ['mode em maiúsculas', manifest({ mode: 'LOOP' })],
  ['sem order', withoutField('order')],
  ['order que não é lista', manifest({ order: 'happy-lullaby' })],
  ['order com id vazio', manifest({ order: [''] })],
  ['order com número', manifest({ order: [1] })],
  ['order com id que falta em items', manifest({ order: ['nope'] })],
  // biome-ignore lint/suspicious/noSparseArray: o buraco é o caso testado.
  ['order esparso [ , ]', manifest({ order: [, 'happy-lullaby'] })],
  ['order esparso new Array(1)', manifest({ order: new Array(1) })],
  ['sem items', withoutField('items')],
  ['items nulo', manifest({ items: null })],
  ['items em lista', manifest({ order: [], items: [track] })],
  ['faixa nula', manifest({ items: { 'happy-lullaby': null } })],
  ['faixa em texto', manifest({ items: { 'happy-lullaby': 'x' } })],
  ['faixa em lista', manifest({ items: { 'happy-lullaby': [] } })],
  ['faixa vazia', manifest({ items: { 'happy-lullaby': {} } })],
  ['sem id', withoutTrackField('id')],
  ['id vazio', withTrack({ id: '' })],
  ['id numérico', withTrack({ id: 1 })],
  ['id diferente da chave', withTrack({ id: 'outra' })],
  ['sem key', withoutTrackField('key')],
  ['key vazia', withTrack({ key: '' })],
  ['key numérica', withTrack({ key: 1 })],
  ['key com URL absoluta', withTrack({ key: 'https://evil.example/music/a.mp3' })],
  ['key com URL sem esquema', withTrack({ key: '//evil.example/music/a.mp3' })],
  ['key com travessia', withTrack({ key: 'music/../archive/a.mp3' })],
  ['key absoluta', withTrack({ key: '/music/a.mp3' })],
  ['key com espaço', withTrack({ key: 'music/a b.mp3' })],
  ['key com vírgula', withTrack({ key: 'music/a,b.mp3' })],
  ['key fora dos prefixos de mídia', withTrack({ key: 'catalogs/music.manifest.json' })],
  ['sem title', withoutTrackField('title')],
  ['title vazio', withTrack({ title: '' })],
  ['title numérico', withTrack({ title: 3 })],
  ['artist numérico', withTrack({ artist: 3 })],
  ['artist nulo', withTrack({ artist: null })],
  ['duração negativa', withTrack({ duration: -1 })],
  ['duração em texto', withTrack({ duration: '39.6' })],
  ['duração nula', withTrack({ duration: null })],
  ['duração infinita', withTrack({ duration: Number.POSITIVE_INFINITY })],
  ['duração NaN', withTrack({ duration: Number.NaN })],
  ['sem ext', withoutTrackField('ext')],
  ['ext wav', withTrack({ ext: 'wav' })],
  ['ext em maiúsculas', withTrack({ ext: 'MP3' })],
  ['credit numérico', withTrack({ credit: 1 })],
];

describe('playlist à mão × esquema zod de antes (#788)', () => {
  it.each(ACCEPTED)('aceita como antes: %s', (_name, data) => {
    const before = oldParseMusicPlaylist(data);
    expect(parseMusicPlaylist(data)).toStrictEqual(JSON.parse(JSON.stringify(before)));
    expect(parseMusicPlaylist(data)).toEqual(before);
    expect(problemMessage(data)).toBeNull();
    expect(MusicManifestSchema.parse(data)).toEqual(before);
    expect(parseFromSchemas(data)).toEqual(before);
  });

  it.each(REJECTED)('recusa como antes: %s', (_name, data) => {
    expect(outcome(oldParseMusicPlaylist, data)).toBe('recusa');
    expect(outcome(parseMusicPlaylist, data)).toBe('recusa');
    expect(problemMessage(data)).toMatch(/^music: /);
    expect(MusicManifestSchema.safeParse(data).success).toBe(false);
    expect(outcome(parseFromSchemas, data)).toBe('recusa');
  });

  it('a única diferença: um id do order que só existe no protótipo de Object é recusado', () => {
    // O `in` de antes achava `constructor` e `toString` no protótipo do objeto e aceitava; a regra
    // nova só conta as faixas de verdade (`Object.hasOwn`), e o player não tenta tocar uma função.
    for (const id of ['constructor', 'toString']) {
      const data = manifest({ order: [id] });
      expect(outcome(oldParseMusicPlaylist, data), id).not.toBe('recusa');
      expect(problemMessage(data), id).toBe(`music: order references missing id "${id}"`);
    }
  });

  it('o mode padrão é loop, e os campos desconhecidos saem', () => {
    const parsed = parseMusicPlaylist(withTrack({ bpm: 120 }));
    expect(parsed.mode).toBe('loop');
    expect(parsed.items['happy-lullaby']).not.toHaveProperty('bpm');
    expect(parseMusicPlaylist(manifest({ extra: true }))).not.toHaveProperty('extra');
  });

  it('uma chave __proto__ em items vira faixa própria, sem trocar o protótipo', () => {
    const data = JSON.parse(
      JSON.stringify(manifest({ order: [], items: {} })).replace(
        '"items":{}',
        `"items":{"__proto__":${JSON.stringify({ ...track, id: '__proto__' })}}`
      )
    );
    const parsed = parseMusicPlaylist(data);
    expect(Object.getPrototypeOf(parsed.items)).toBe(Object.prototype);
    expect(Object.hasOwn(parsed.items, '__proto__')).toBe(true);
  });
});

describe('cada campo lido uma vez (#788)', () => {
  /** Um objeto cujo getter devolve `first` na primeira leitura e `later` nas seguintes. */
  function shifty<T>(target: Record<string, unknown>, field: string, first: T, later: T) {
    let reads = 0;
    Object.defineProperty(target, field, {
      enumerable: true,
      get: () => {
        reads += 1;
        return reads === 1 ? first : later;
      },
    });
    return target;
  }

  const evil = 'https://evil.example/a.mp3';

  it('a key da saída é a que foi validada, mesmo com um getter que muda', () => {
    for (const parse of [parseMusicPlaylist, (d: unknown) => MusicManifestSchema.parse(d)]) {
      const item = shifty({ ...track }, 'key', track.key, evil);
      const parsed = parse(manifest({ items: { 'happy-lullaby': item } }));
      expect(parsed.items['happy-lullaby'].key).toBe(track.key);
    }
  });

  it('um getter que começa inválido é recusado, mesmo que depois fique válido', () => {
    const item = shifty({ ...track }, 'key', evil, track.key);
    expect(outcome(parseMusicPlaylist, manifest({ items: { 'happy-lullaby': item } }))).toBe(
      'recusa'
    );
  });

  it('o mode, o order e os items da raiz também são lidos uma vez', () => {
    const root = shifty(manifest(), 'mode', 'single', 'radio');
    shifty(root, 'order', ['happy-lullaby'], ['nope']);
    shifty(root, 'items', { 'happy-lullaby': track }, null);
    const parsed = parseMusicPlaylist(root);
    expect(parsed.mode).toBe('single');
    expect(parsed.order).toEqual(['happy-lullaby']);
    expect(parsed.items['happy-lullaby'].key).toBe(track.key);
  });
});

describe('caminho do problema (#788, #475)', () => {
  it('aponta o campo como o path de um issue do zod', () => {
    expect(musicPlaylistError(null)?.path).toEqual([]);
    expect(musicPlaylistError(manifest({ version: 2 }))?.path).toEqual(['version']);
    // biome-ignore lint/suspicious/noSparseArray: o buraco é o caso testado.
    expect(musicPlaylistError(manifest({ order: ['happy-lullaby', , 'x'] }))?.path).toEqual([
      'order',
      1,
    ]);
    expect(musicPlaylistError(manifest({ order: ['happy-lullaby', 'nope'] }))?.path).toEqual([
      'order',
      1,
    ]);
    expect(musicPlaylistError(withTrack({ ext: 'wav' }))?.path).toEqual([
      'items',
      'happy-lullaby',
      'ext',
    ]);
    expect(musicPlaylistError(withTrack({ id: 'outra' }))?.path).toEqual([
      'items',
      'happy-lullaby',
      'id',
    ]);
  });

  it('o esquema emite um issue custom com esse caminho e a mesma mensagem', () => {
    const result = MusicManifestSchema.safeParse(withTrack({ ext: 'wav' }));
    expect(result.error?.issues).toMatchObject([
      {
        code: 'custom',
        path: ['items', 'happy-lullaby', 'ext'],
        message: 'music: items["happy-lullaby"].ext precisa ser mp3 ou ogg.',
      },
    ]);
  });

  it('o tipo de entrada aceita a playlist sem mode, e a saída sempre o tem', () => {
    const input: z.input<typeof MusicManifestSchema> = {
      version: 1,
      catalog: 'music',
      order: [],
      items: {},
    };
    const output: z.output<typeof MusicManifestSchema> = MusicManifestSchema.parse(input);
    expect(output.mode).toBe('loop');
  });
});

describe('mensagens da playlist (#788)', () => {
  it('apontam o primeiro problema, com o caminho, em português', () => {
    expect(problemMessage(null)).toBe('music: o manifesto precisa ser um objeto.');
    expect(problemMessage(manifest({ version: 2 }))).toBe('music: version precisa ser 1.');
    expect(problemMessage(manifest({ mode: 'radio' }))).toBe(
      'music: mode precisa ser loop, shuffle, single.'
    );
    expect(problemMessage(manifest({ order: [''] }))).toBe(
      'music: order precisa ser uma lista de ids não vazios.'
    );
    expect(problemMessage(withTrack({ ext: 'wav' }))).toBe(
      'music: items["happy-lullaby"].ext precisa ser mp3 ou ogg.'
    );
    expect(problemMessage(withTrack({ duration: -1 }))).toBe(
      'music: items["happy-lullaby"].duration precisa ser um número de segundos, 0 ou mais.'
    );
    expect(problemMessage(withTrack({ key: 'https://evil.example/a.mp3' }))).toBe(
      'music: items["happy-lullaby"].key: key de mídia inválida: prefixo de mídia, sem URL absoluta, travessia, espaço ou vírgula.'
    );
    expect(problemMessage(withTrack({ id: 'outra' }))).toBe(
      'music: items["happy-lullaby"].id is "outra" (must match key)'
    );
  });
});
