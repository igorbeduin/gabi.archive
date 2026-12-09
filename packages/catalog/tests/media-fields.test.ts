import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSiteImage } from '../src/db-paths';
import {
  DatabaseIndexSchema,
  parseSiteConfig,
  SiteConfigSchema,
  SiteImageSchema,
} from '../src/db-schemas';
import {
  ArchiveManifestSchema,
  ColagensManifestSchema,
  DirectoryManifestSchema,
  MediaKeySchema,
  MusicManifestSchema,
  parseShowcaseCase,
  ShowcaseCaseSchema,
} from '../src/schemas';

/**
 * Todo campo que guarda key ou URL de mídia usa a regra de mídia (#206, fecha a cadeia #197 →
 * #203 → #205). O teste percorre os schemas de verdade: um campo novo cujo nome pareça de mídia e
 * que não use `MediaKeySchema` (ou `SiteImageSchema`, no `ogImage`) faz o teste falhar.
 */

/**
 * Todo documento que o banco guarda. Os schemas do ingest (`src/ingest/types.ts`, como o
 * `ProjectMetaSchema` com `cover` e `media[].file`) ficam de fora: são nomes de arquivo da pasta de
 * origem, não keys gravadas no banco; o ingest os transforma nas keys destes schemas.
 */
const ROOTS = {
  archive: ArchiveManifestSchema,
  colagens: ColagensManifestSchema,
  directory: DirectoryManifestSchema,
  music: MusicManifestSchema,
  showcase: ShowcaseCaseSchema,
  index: DatabaseIndexSchema,
  site: SiteConfigSchema,
};
const MEDIA_RULES = new Set<unknown>([MediaKeySchema, SiteImageSchema]);
/** Nome de campo que guarda mídia: o termo em qualquer posição (`thumbnail`, `coverKey`, `videoSrc`). */
const MEDIA_NAME =
  /(key|src|url|href|file|asset)s?$|image|video|audio|poster|thumb|logo|icon|cover|preview|media/i;
/**
 * Campos cujo nome casa com `MEDIA_NAME` e que não guardam mídia, cada um com o motivo. A exceção
 * é pelo caminho, não pelo nome: um `url` novo em outro documento continua reprovando (#266).
 */
const NOT_MEDIA = new Map<string, string>([
  ['index.mediaPrefixes[]', 'lista de prefixos do bucket no índice, não uma key'],
  ['site.contact.sites[].url', 'link externo da `/contato` (#266, #540), só https: (`isHttpsUrl`)'],
]);

/**
 * Campos validados por uma regra escrita à mão (`z.custom`), que o walker não consegue abrir, cada
 * um com o motivo de não guardar mídia. Um `z.custom` em outro caminho continua reprovando.
 */
const CUSTOM_NOT_MEDIA = new Map<string, string>([
  [
    'site.sparkles',
    'brilhinhos (#770, `sparklesError`): só hex de 6 algarismos, números e interruptores',
  ],
]);

type Field = { path: string; name: string; media: boolean };

/**
 * Documentos validados inteiros por uma regra escrita à mão (`z.custom`), que o walker não abre,
 * com os campos de mídia de cada um. A playlist (#788, `readMusicPlaylist`) confere a `key` de cada
 * faixa com `isSrcsetSafeMediaKey`, a regra do `MediaKeySchema`; o teste "a regra à mão da
 * playlist recusa a key fora da regra de mídia" prova isso. Os outros campos da faixa são texto,
 * número ou enum, e o teste "a playlist guarda só os campos revistos" fixa a lista: um campo novo
 * na faixa obriga a rever este mapa.
 */
const CUSTOM_MEDIA = new Map<string, Field[]>([
  ['music', [{ path: 'music.items{}.key', name: 'key', media: true }]],
]);

/** Os campos de texto de um schema zod 4, com o nome e se usam uma regra de mídia. */
function stringFields(schema: unknown, path: string, name = ''): Field[] {
  const def = (schema as { _zod?: { def?: Record<string, unknown> } })?._zod?.def;
  if (!def) {
    return [];
  }
  switch (def.type) {
    case 'object':
      return Object.entries(def.shape as Record<string, unknown>).flatMap(([key, value]) =>
        stringFields(value, `${path}.${key}`, key)
      );
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
    case 'catch':
    case 'prefault':
    case 'nonoptional':
      if (MEDIA_RULES.has(def.innerType)) {
        return [{ path, name, media: true }];
      }
      return stringFields(def.innerType, path, name);
    case 'array':
      return stringFields(def.element, `${path}[]`, name);
    case 'record':
      return stringFields(def.valueType, `${path}{}`, name);
    case 'union':
      return (def.options as unknown[]).flatMap((option, i) =>
        stringFields(option, `${path}|${i}`, name)
      );
    case 'pipe':
      // `z.preprocess(fn, schema)`: o `in` é a transformação, o schema de verdade está no `out`.
      return [...stringFields(def.in, path, name), ...stringFields(def.out, path, name)];
    case 'lazy':
      return stringFields((def.getter as () => unknown)(), path, name);
    case 'string':
      return [{ path, name, media: MEDIA_RULES.has(schema) }];
    case 'literal':
    case 'enum':
    case 'number':
    case 'boolean':
    case 'transform':
      return [];
    case 'custom':
      if (CUSTOM_MEDIA.has(path)) {
        return CUSTOM_MEDIA.get(path) as Field[];
      }
      if (CUSTOM_NOT_MEDIA.has(path)) {
        return [];
      }
      throw new Error(
        `media-fields: z.custom sem entrada em CUSTOM_MEDIA (campos de mídia) nem em CUSTOM_NOT_MEDIA (motivo): ${path}`
      );
    default:
      // Um tipo que o walker não conhece podia esconder um campo de mídia: falha alto.
      throw new Error(`media-fields: tipo de schema não tratado em ${path}: ${String(def.type)}`);
  }
}

const fields = Object.entries(ROOTS).flatMap(([root, schema]) => stringFields(schema, root));

describe('campos de mídia (#206)', () => {
  it('a varredura acha os campos dos schemas', () => {
    // Guarda do próprio teste: se o walker parar de entrar nos schemas, ele não prova nada.
    expect(fields.length).toBeGreaterThan(50);
  });

  it('todo campo de mídia conhecido usa a regra', () => {
    const media = fields.filter((field) => field.media).map((field) => field.path);
    expect(media.sort()).toEqual(
      [
        'archive.items{}.copies[].key',
        'archive.items{}.images[].copies[].key',
        'archive.items{}.images[].key',
        'archive.items{}.key',
        'colagens.background.copies[].key',
        'colagens.background.key',
        'colagens.items{}.copies[].key',
        'colagens.items{}.key',
        'directory.items{}.hover.key',
        'music.items{}.key',
        'showcase.media[]|0.src',
        'showcase.videoPreview',
        'site.site.ogImage',
      ].sort()
    );
  });

  it('nenhum campo com nome de mídia fica sem a regra', () => {
    const unruled = fields.filter(
      (field) => MEDIA_NAME.test(field.name) && !NOT_MEDIA.has(field.path) && !field.media
    );
    expect(unruled.map((field) => field.path)).toEqual([]);
  });

  it('a playlist guarda só os campos revistos para o CUSTOM_MEDIA (#788)', () => {
    const track = {
      id: 'a',
      key: 'music/a-abc.mp3',
      title: 'A',
      artist: 'B',
      duration: 1,
      ext: 'mp3',
      credit: 'C',
      coverKey: 'https://x.example/a.jpg',
    };
    const parsed = MusicManifestSchema.parse({
      version: 1,
      catalog: 'music',
      order: ['a'],
      items: { a: track },
    });
    // Um campo novo aqui (por exemplo uma capa) tem de entrar no `CUSTOM_MEDIA` se guardar mídia.
    expect(Object.keys(parsed.items.a).sort()).toEqual(
      ['artist', 'credit', 'duration', 'ext', 'id', 'key', 'title'].sort()
    );
  });

  it('a regra à mão da playlist recusa a key fora da regra de mídia (#788)', () => {
    const track = { id: 'a', key: 'music/a-abc.mp3', title: 'A', ext: 'mp3' };
    const playlist = (key: string) => ({
      version: 1,
      catalog: 'music',
      order: ['a'],
      items: { a: { ...track, key } },
    });
    expect(MusicManifestSchema.safeParse(playlist('music/a-abc.mp3')).success).toBe(true);
    for (const key of ['https://x.example/a.mp3', 'music/../a.mp3', 'music/a b.mp3', '']) {
      const result = MusicManifestSchema.safeParse(playlist(key));
      expect(result.success, key).toBe(false);
      expect(result.error?.issues[0]?.message, key).toMatch(/key de mídia inválida/);
    }
  });

  it('a regex de nome pega os nomes de mídia comuns e só as exceções listadas', () => {
    for (const name of [
      'thumbnail',
      'images',
      'videos',
      'imageKey',
      'coverKey',
      'posterSrc',
      'videoSrc',
      'audioKey',
      'backgroundKey',
      'file',
      'asset',
      'logoUrl',
      'href',
    ]) {
      expect(MEDIA_NAME.test(name), name).toBe(true);
    }
    // Os campos de texto de hoje que não são mídia não casam, fora as exceções nomeadas.
    const matched = new Set(
      fields.filter((f) => MEDIA_NAME.test(f.name) && !f.media).map((f) => f.path)
    );
    expect([...matched].sort()).toEqual([...NOT_MEDIA.keys()].sort());
  });
});

describe('mídia do Showcase e ogImage (#206)', () => {
  const DB = join(import.meta.dirname, '..', 'db');
  const read = (name: string) => JSON.parse(readFileSync(join(DB, name), 'utf8'));

  it('o case recusa mídia e videoPreview absolutos ou com separador', () => {
    const [file] = readdirSync(join(DB, 'showcase')).filter((n) => !n.startsWith('_'));
    const showcase = read(`showcase/${file}`);
    for (const bad of ['https://x.example/a.jpg', '//x.example/a.jpg', 'showcase/a b.jpg', '']) {
      expect(
        () => parseShowcaseCase({ ...showcase, media: [{ ...showcase.media[0], src: bad }] }),
        bad
      ).toThrow(/key de mídia inválida/);
      expect(() => parseShowcaseCase({ ...showcase, videoPreview: bad }), bad).toThrow(
        /key de mídia inválida/
      );
    }
  });

  it('o ogImage aceita key de mídia ou caminho do site, e recusa o resto', () => {
    for (const ok of ['/images/og-default.jpg', '/og.png', 'showcase/a-leste-abc.jpg']) {
      expect(isSiteImage(ok), ok).toBe(true);
    }
    for (const bad of [
      'https://x.example/og.jpg',
      '//x.example/og.jpg',
      '/images/../secret.jpg',
      '/images/og.svg',
      // Key de mídia que não é imagem não serve de og:image.
      'videos/a.mp4',
      'music/x.mp3',
      'images/og.jpg',
      '',
    ]) {
      expect(isSiteImage(bad), bad).toBe(false);
    }
    const site = read('site.json');
    expect(() =>
      parseSiteConfig({ ...site, site: { ...site.site, ogImage: 'https://x.example/og.jpg' } })
    ).toThrow(/imagem inválida/);
  });
});
