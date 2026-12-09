import { isSrcsetSafeMediaKey, MEDIA_KEY_ERROR } from './db-paths.ts';

/**
 * A playlist do player do site (#39), validada à mão, sem zod (#788): o site a confere no navegador
 * antes de tocar (ADR 016), e o zod não entra no JS do cliente por isso. É a regra única: o
 * `MusicManifestSchema` de `schemas.ts` a usa por `z.custom`, como o `SparklesSchema` usa a de
 * `sparkles.ts`, e um teste de paridade a compara com o esquema zod de antes.
 *
 * Cada campo é lido uma vez só, e a saída sai desses valores: um getter não consegue mostrar um
 * valor à validação e outro à saída.
 */

/** `loop`: playlist em ordem, repetindo. `shuffle`: ordem sorteada. `single`: a primeira, em repetição. */
export const MUSIC_MODES = ['loop', 'shuffle', 'single'] as const;
export type MusicMode = (typeof MUSIC_MODES)[number];

/** Extensões de áudio que o admin grava. */
export const MUSIC_EXTENSIONS = ['mp3', 'ogg'] as const;

/** Um arquivo de áudio da playlist. Os bytes ficam em `music/`. */
export type MusicTrack = {
  id: string;
  /** Key completa, com extensão (`music/<slug>-<stamp>.mp3`). */
  key: string;
  title: string;
  artist?: string;
  /** Segundos, lidos do arquivo no upload. */
  duration?: number;
  ext: (typeof MUSIC_EXTENSIONS)[number];
  /** Linha de licença e fonte, como `CC0 — opengameart.org/content/…`. */
  credit?: string;
};

/** A playlist depois da leitura: o `mode` sempre presente. */
export type MusicManifest = {
  version: 1;
  catalog: 'music';
  mode: MusicMode;
  order: string[];
  items: Record<string, MusicTrack>;
};

/** A playlist como fica gravada: sem `mode`, vale `loop`. */
export type MusicManifestInput = Omit<MusicManifest, 'mode'> & { mode?: MusicMode };

/**
 * O primeiro problema da playlist: o caminho do campo (como o `path` de um issue do zod) e a
 * mensagem em português, com o prefixo "music: ".
 */
export type MusicPlaylistProblem = { path: (string | number)[]; message: string };

type Read<T> = { value: T } | { problem: MusicPlaylistProblem };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

const isOptionalText = (value: unknown): value is string | undefined =>
  value === undefined || typeof value === 'string';

const isOptionalSeconds = (value: unknown): value is number | undefined =>
  value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= 0);

const isOneOf = <T extends string>(options: readonly T[], value: unknown): value is T =>
  options.includes(value as T);

const fail = (path: (string | number)[], message: string): { problem: MusicPlaylistProblem } => ({
  problem: { path, message: `music: ${message}` },
});

/** A faixa `items[name]`, lida campo a campo uma vez, só com os campos conhecidos. */
function readTrack(name: string, track: unknown): Read<MusicTrack> {
  const at = `items[${JSON.stringify(name)}]`;
  const path = (field?: string) => (field ? ['items', name, field] : ['items', name]);
  if (!isRecord(track)) {
    return fail(path(), `${at} precisa ser um objeto.`);
  }
  const { id, key, title, artist, duration, ext, credit } = track;
  const checks: [boolean, string, string][] = [
    [isText(id), 'id', 'precisa ser um texto não vazio.'],
    [isText(key) && isSrcsetSafeMediaKey(key), 'key', `${MEDIA_KEY_ERROR}.`],
    [isText(title), 'title', 'precisa ser um texto não vazio.'],
    [isOptionalText(artist), 'artist', 'precisa ser um texto.'],
    [isOptionalSeconds(duration), 'duration', 'precisa ser um número de segundos, 0 ou mais.'],
    [isOneOf(MUSIC_EXTENSIONS, ext), 'ext', `precisa ser ${MUSIC_EXTENSIONS.join(' ou ')}.`],
    [isOptionalText(credit), 'credit', 'precisa ser um texto.'],
  ];
  const bad = checks.find(([ok]) => !ok);
  if (bad) {
    const [, field, problem] = bad;
    return fail(path(field), `${at}.${field}${field === 'key' ? ':' : ''} ${problem}`);
  }
  // Os `checks` acima já conferiram os tipos; o TypeScript não estreita por eles.
  return {
    value: {
      id: id as string,
      key: key as string,
      title: title as string,
      ...(artist === undefined ? {} : { artist: artist as string }),
      ...(duration === undefined ? {} : { duration: duration as number }),
      ext: ext as MusicTrack['ext'],
      ...(credit === undefined ? {} : { credit: credit as string }),
    },
  };
}

/** Os ids do `order`, lidos por índice: um buraco de lista esparsa é recusado. */
function readOrder(order: unknown): Read<string[]> {
  if (!Array.isArray(order)) {
    return fail(['order'], 'order precisa ser uma lista de ids não vazios.');
  }
  const ids: string[] = [];
  const length = order.length;
  for (let index = 0; index < length; index += 1) {
    const id: unknown = order[index];
    if (!isText(id)) {
      return fail(['order', index], 'order precisa ser uma lista de ids não vazios.');
    }
    ids.push(id);
  }
  return { value: ids };
}

/** As faixas de `items`, cada uma lida uma vez. */
function readItems(items: unknown): Read<Record<string, MusicTrack>> {
  if (!isRecord(items)) {
    return fail(['items'], 'items precisa ser um objeto de faixas.');
  }
  const tracks: [string, MusicTrack][] = [];
  for (const [name, raw] of Object.entries(items)) {
    const track = readTrack(name, raw);
    if ('problem' in track) {
      return track;
    }
    tracks.push([name, track.value]);
  }
  // `fromEntries` cria propriedades próprias: uma chave `__proto__` não troca o protótipo.
  return { value: Object.fromEntries(tracks) };
}

/**
 * A playlist lida e conferida numa passada só: a forma do manifesto e de cada faixa, a key de mídia
 * segura (`isSrcsetSafeMediaKey`), cada id do `order` em `items` e cada id igual à sua chave. A
 * pasta e a extensão da `key` não são conferidas aqui (#465): só o `parseMusicManifest`, de quem
 * grava, confere. Devolve a playlist normalizada (só os campos conhecidos, `mode` padrão `loop`)
 * ou o primeiro problema.
 */
export function readMusicPlaylist(value: unknown): Read<MusicManifest> {
  if (!isRecord(value)) {
    return fail([], 'o manifesto precisa ser um objeto.');
  }
  const { version, catalog, mode, order, items } = value;
  if (version !== 1) {
    return fail(['version'], 'version precisa ser 1.');
  }
  if (catalog !== 'music') {
    return fail(['catalog'], 'catalog precisa ser "music".');
  }
  if (mode !== undefined && !isOneOf(MUSIC_MODES, mode)) {
    return fail(['mode'], `mode precisa ser ${MUSIC_MODES.join(', ')}.`);
  }
  const ids = readOrder(order);
  if ('problem' in ids) {
    return ids;
  }
  const tracks = readItems(items);
  if ('problem' in tracks) {
    return tracks;
  }
  // As duas mensagens abaixo são as dos outros catálogos (`schemas.ts`), em inglês.
  const missing = ids.value.findIndex((id) => !Object.hasOwn(tracks.value, id));
  if (missing !== -1) {
    return fail(['order', missing], `order references missing id "${ids.value[missing]}"`);
  }
  for (const [name, track] of Object.entries(tracks.value)) {
    if (track.id !== name) {
      return fail(['items', name, 'id'], `items["${name}"].id is "${track.id}" (must match key)`);
    }
  }
  return {
    value: {
      version: 1,
      catalog: 'music',
      mode: mode ?? 'loop',
      order: ids.value,
      items: tracks.value,
    },
  };
}

/** O primeiro problema de `value` como playlist (caminho e mensagem), ou `null` se ela é válida. */
export function musicPlaylistError(value: unknown): MusicPlaylistProblem | null {
  const read = readMusicPlaylist(value);
  return 'problem' in read ? read.problem : null;
}

/**
 * A playlist como o player do site a lê: só os campos conhecidos e o `mode` padrão (`loop`). Lança
 * um `Error` com a mensagem do primeiro problema se ela é inválida.
 */
export function parseMusicPlaylist(value: unknown): MusicManifest {
  const read = readMusicPlaylist(value);
  if ('problem' in read) {
    throw new Error(read.problem.message);
  }
  return read.value;
}
