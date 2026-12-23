import { z } from 'zod';
import { isProjectSlug, isSrcsetSafeMediaKey, MEDIA_KEY_ERROR } from './db-paths.ts';
import { HEX_COLOR_PATTERN, isHexColor } from './hex-color.ts';
import type { LocalizedPaths, Resolved } from './locale.ts';
import { LocalizedTextSchema, localized } from './locale-schemas.ts';
import {
  type MusicManifest,
  type MusicManifestInput,
  parseMusicPlaylist,
  readMusicPlaylist,
} from './music-playlist.ts';

export { HEX_COLOR_PATTERN, isHexColor };

/**
 * Optimized derivatives stored next to a still's fallback (`<stem>.avif`,
 * `<stem>.webp`). `ResponsiveImage` emits one `<source>` per format, and a
 * `<source>` that 404s breaks the image instead of falling back, so a still
 * must only list what really exists in the bucket.
 */
export const ImageFormatSchema = z.enum(['avif', 'webp']);
export type ImageFormat = z.infer<typeof ImageFormatSchema>;

/** What the ingest generates. Items without `formats` predate the field. */
export const DEFAULT_IMAGE_FORMATS: readonly ImageFormat[] = ['avif', 'webp'];

export function imageFormatsOf(formats?: readonly ImageFormat[]): readonly ImageFormat[] {
  return formats ?? DEFAULT_IMAGE_FORMATS;
}

/**
 * Key de mídia do Acervo, das Colagens (#197), do hover dos diretórios e da playlist (#203): o site
 * a usa no `src` (e, nas imagens, no `srcset`). Uma URL absoluta apontaria a mídia para fora do
 * bucket, e um espaço ou uma vírgula abririam outro candidato no `srcset`. O admin recusa ao salvar.
 */
export const MediaKeySchema = z.string().min(1).refine(isSrcsetSafeMediaKey, {
  message: MEDIA_KEY_ERROR,
});

/**
 * Teto da largura de uma cópia menor (#696), em px: bem acima de qualquer tela (e do PNG 2000 ×
 * 3000 da exportação), e longe do número que o JavaScript escreveria como `1e+21`, que viraria um
 * descritor inválido no `srcset`.
 */
export const MEDIA_COPY_MAX_WIDTH = 20000;

/**
 * Cópias menores de uma imagem (#696): WebP em chaves próprias, cada um com a largura real do
 * arquivo em px. O site monta o `srcset` com elas; sem o campo (ou com a lista vazia), nada muda. A
 * cópia é **parte da peça**: mora no prefixo dela, e toda conferência de mídia a conta
 * (`mediaObjectKeys`). `key` é a chave completa do objeto, com a extensão, no nome da peça
 * (`isCopyKeyOf`).
 */
const mediaCopiesSchema = (prefix: 'archive/' | 'colagens/') =>
  z
    .array(
      z
        .object({
          width: z.number().int().positive().max(MEDIA_COPY_MAX_WIDTH),
          key: MediaKeySchema,
        })
        .refine(({ key }) => key.startsWith(prefix) && key.endsWith('.webp'), {
          message: `cópia menor: a key precisa estar em ${prefix} e terminar em .webp`,
          path: ['key'],
        })
    )
    .refine((copies) => new Set(copies.map(({ width }) => width)).size === copies.length, {
      message: 'cópias menores com a mesma largura',
    })
    .optional();

/** A versão da cópia, o que vem depois do `<stem>-<largura>w-`: o carimbo da geração. */
const COPY_VERSION_TEXT = /^[a-z0-9]+$/;
/** O que vem depois do `<stem>-<largura>w-` na chave da cópia: a versão, sem outro caractere. */
const COPY_VERSION = /^[a-z0-9]+\.webp$/;
/** A chave inteira da cópia: só letras, dígitos, `/`, `.`, `_` e `-` (nada de `%`, `?`, `#`, aspas). */
const COPY_KEY_CHARS = /^[A-Za-z0-9/._-]+$/;

/**
 * A chave da cópia é a da imagem dela (#696): `<stem>-<largura>w-<versão>.webp`, em que `<stem>` é a
 * key da imagem sem extensão, `<largura>` é o `width` da cópia e `<versão>` é `[a-z0-9]+` (o admin e
 * o script da cópia única usam o carimbo da geração, base 36). Isso prende a cópia ao nome e ao
 * prefixo da imagem, e uma cópia refeita nunca reusa a chave (e o cache) da anterior. A unicidade
 * no bucket não sai daqui: é de quem grava a cópia (ADR 010, #697/#698).
 */
export function isCopyKeyOf(imageKey: string, copy: { key: string; width: number }): boolean {
  const head = copyKeyHead(imageKey, copy.width);
  return (
    COPY_KEY_CHARS.test(copy.key) &&
    copy.key.startsWith(head) &&
    COPY_VERSION.test(copy.key.slice(head.length))
  );
}

/** O começo da chave de toda cópia da imagem nessa largura: `<key sem extensão>-<largura>w-`. */
function copyKeyHead(imageKey: string, width: number): string {
  return `${imageKey.replace(/\.[a-z0-9]{2,5}$/i, '')}-${width}w-`;
}

/**
 * A chave da cópia menor da imagem `imageKey` na largura `width` (#696), a única forma que o
 * `isCopyKeyOf` aceita. Quem grava (#697, #698) e o fixture dos E2E montam a chave por aqui. Lança
 * com largura fora do esquema, versão que não é `[a-z0-9]+` ou chave com caractere fora da regra.
 */
export function copyKeyOf(imageKey: string, width: number, version: string): string {
  if (!Number.isInteger(width) || width <= 0 || width > MEDIA_COPY_MAX_WIDTH) {
    throw new Error(`cópia menor: largura inválida (${width})`);
  }
  if (!COPY_VERSION_TEXT.test(version)) {
    throw new Error(`cópia menor: versão inválida ("${version}"), use [a-z0-9]+`);
  }
  const key = `${copyKeyHead(imageKey, width)}${version}.webp`;
  if (!isCopyKeyOf(imageKey, { key, width })) {
    throw new Error(`cópia menor: chave inválida para "${imageKey}"`);
  }
  return key;
}

/** Toda cópia da imagem está no nome dela (`isCopyKeyOf`): a regra de cada imagem com `copies`. */
const copiesMatchImage = {
  check: (image: { key: string; copies?: { key: string; width: number }[] }) =>
    (image.copies ?? []).every((copy) => isCopyKeyOf(image.key, copy)),
  message: {
    message: 'cópia menor fora do nome da imagem: use <key sem extensão>-<largura>w-<versão>.webp',
    path: ['copies'],
  },
};

/** Slug do projeto, o mesmo do admin e do ingest (#205): o site monta `showcase/<slug>.json`. */
export const ProjectSlugSchema = z.string().refine(isProjectSlug, {
  message: 'slug de projeto inválido: minúsculas, dígitos e hífen',
});

/** Acervo keys that still carry the fallback's extension (`archive/<id>-<stamp>.png`). */
const ARCHIVE_KEY_WITH_EXT = /\.(jpe?g|png|webp|avif)$/i;

/**
 * Limite de caracteres da descrição de uma peça do Acervo (#417), em cada idioma. Medido no
 * Lightbox em 1920 × 1080 e 1366 × 768 (vale o menor): com a descrição no limite, a caixa rosa
 * (data, título de duas linhas e descrição) não passa da altura visível da coluna das imagens.
 * É a única fonte do número: o schema e o contador do admin leem daqui.
 */
export const ARCHIVE_DESCRIPTION_MAX_LENGTH = 1000;

/**
 * Vídeo do Acervo (#814), como principal ou auxiliar: MP4 ou WebM, as extensões de vídeo que a rota
 * de upload aceita (`apps/admin/functions/lib/media-types.ts`). Como no Showcase, a key é o próprio
 * objeto, **com** a extensão (`archive/<id>-<carimbo>.mp4`): um vídeo não tem fallback nem
 * derivados, então não leva `ext`, `formats` nem `copies` (as cópias menores da #696 são de imagem).
 * A peça é vídeo pela extensão da key, sem campo de tipo: as duas coisas nunca discordam.
 */
const ARCHIVE_VIDEO_KEY = /\.(mp4|webm)$/i;

/** A extensão de vídeo da key do Acervo (#814), ou `null` quando a mídia é uma imagem. */
export function archiveVideoExt(key: string): 'mp4' | 'webm' | null {
  const match = ARCHIVE_VIDEO_KEY.exec(key);
  return match ? (match[1].toLowerCase() as 'mp4' | 'webm') : null;
}

export function isArchiveVideoKey(key: string): boolean {
  return archiveVideoExt(key) !== null;
}

/** A regra do vídeo (#814), na principal e nas auxiliares: nada dos campos de imagem parada. */
const videoWithoutStillFields = {
  check: (media: { key: string; ext?: unknown; formats?: unknown; copies?: unknown }) =>
    !isArchiveVideoKey(media.key) ||
    (media.ext === undefined && media.formats === undefined && media.copies === undefined),
  message: {
    message:
      'vídeo do Acervo: a key é o objeto (.mp4 ou .webm) e não leva "ext", "formats" nem "copies"',
    path: ['key'],
  },
};

/**
 * Imagem auxiliar de uma peça do Acervo (#417): mesma convenção da principal (key sem extensão,
 * fallback em `ext`, derivados em `formats`). O site a mostra abaixo da principal, no Lightbox.
 * Também pode ser um vídeo (#814): aí a key termina em `.mp4` ou `.webm` (`isArchiveVideoKey`).
 */
export const ArchiveImageSchema = z
  .object({
    key: MediaKeySchema,
    width: z.number().positive(),
    height: z.number().positive(),
    ext: z.enum(['jpg', 'png', 'webp', 'avif']).optional(),
    formats: z.array(ImageFormatSchema).optional(),
    copies: mediaCopiesSchema('archive/'),
  })
  // Imagem: sempre sem extensão (o fallback vem de `ext`), só o upload do admin cria auxiliares.
  // Vídeo (#814): a extensão de vídeo é a única que a key de uma auxiliar pode ter.
  .refine((image) => !ARCHIVE_KEY_WITH_EXT.test(image.key), {
    message: 'key de imagem auxiliar com extensão: use a key sem extensão e o campo "ext"',
    path: ['key'],
  })
  .refine(videoWithoutStillFields.check, videoWithoutStillFields.message)
  .refine(copiesMatchImage.check, copiesMatchImage.message);

export const ArchiveItemSchema = z
  .object({
    id: z.string().min(1),
    /** Imagem: key sem extensão + `ext`; vídeo (#814): a key com `.mp4` ou `.webm`. */
    key: MediaKeySchema,
    /** Ignorado (#384): o alt de toda imagem é o título. Fica opcional para ler manifestos antigos. */
    alt: LocalizedTextSchema.optional(),
    title: LocalizedTextSchema,
    date: z.string(),
    client: z.string().optional(),
    width: z.number().positive(),
    height: z.number().positive(),
    ext: z.enum(['jpg', 'png', 'webp', 'avif']).optional(),
    formats: z.array(ImageFormatSchema).optional(),
    copies: mediaCopiesSchema('archive/'),
    /** Texto da peça no Lightbox (#417), só texto (nunca HTML). Opcional: peças antigas não têm. */
    description: localized(z.string().max(ARCHIVE_DESCRIPTION_MAX_LENGTH)).optional(),
    /** Mídias auxiliares, na ordem de exibição (#417, vídeo desde a #814). A principal é `key`. */
    images: z.array(ArchiveImageSchema).optional(),
  })
  .refine(videoWithoutStillFields.check, videoWithoutStillFields.message)
  .refine(copiesMatchImage.check, copiesMatchImage.message);

export function archiveKeyHasExt(key: string): boolean {
  return ARCHIVE_KEY_WITH_EXT.test(key);
}

/**
 * Derivatives of an Acervo item. Before #41 the admin saved a replaced file as
 * one object under a key with its extension and wrote no `formats`: such an
 * item has no `.avif`/`.webp`, so it must not default to the ingest's two.
 */
export function archiveFormatsOf(item: {
  key: string;
  formats?: readonly ImageFormat[];
}): readonly ImageFormat[] {
  if (item.formats) {
    return item.formats;
  }
  // Vídeo (#814): um objeto só, sem derivados.
  return archiveKeyHasExt(item.key) || isArchiveVideoKey(item.key) ? [] : DEFAULT_IMAGE_FORMATS;
}

export const ArchiveManifestSchema = z.object({
  version: z.literal(1),
  catalog: z.literal('archive'),
  order: z.array(z.string().min(1)),
  items: z.record(z.string(), ArchiveItemSchema),
});

export const DirectoryHoverSchema = z.object({
  key: MediaKeySchema,
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  /** Ignorado (#384): o alt do fundo de hover é o título do projeto. */
  alt: z.string().optional(),
});

/**
 * Ano de um case (#721), mostrado à direita do título nas listas de Branding e Trabalhos. A faixa
 * só barra erro de digitação (um ano de 2 ou 5 algarismos); o admin e o site leem daqui.
 */
export const DIRECTORY_YEAR_MIN = 1900;
export const DIRECTORY_YEAR_MAX = 2100;

export const DirectoryYearSchema = z
  .number()
  .int({ message: 'ano do case: um número inteiro' })
  .min(DIRECTORY_YEAR_MIN, {
    message: `ano do case: de ${DIRECTORY_YEAR_MIN} a ${DIRECTORY_YEAR_MAX}`,
  })
  .max(DIRECTORY_YEAR_MAX, {
    message: `ano do case: de ${DIRECTORY_YEAR_MIN} a ${DIRECTORY_YEAR_MAX}`,
  });

/**
 * O ano digitado no admin (#721): vazio é "sem ano" (`null`); um ano fora do `DirectoryYearSchema`
 * (letra, fração, fora da faixa) é `undefined`, e o campo fica marcado como inválido.
 */
export function parseDirectoryYearInput(value: string): number | null | undefined {
  const text = value.trim();
  if (text === '') {
    return null;
  }
  if (!/^\d+$/.test(text)) {
    return undefined;
  }
  const parsed = DirectoryYearSchema.safeParse(Number(text));
  return parsed.success ? parsed.data : undefined;
}

/** Cor hex de 6 algarismos (#720); a regex mora em `hex-color.ts`, sem zod (#561). */
export const HexColorSchema = z
  .string()
  .regex(HEX_COLOR_PATTERN, { message: 'cor: hex de 6 algarismos, como #1a2b3c' });

/**
 * A cor digitada no admin (#720), em minúsculas: vazio é "sem cor" (`null`); o `#` é opcional; o
 * que não for hex de 6 algarismos é `undefined`, e o campo fica marcado como inválido.
 */
export function parseHexColorInput(value: string): string | null | undefined {
  const text = value.trim();
  if (text === '') {
    return null;
  }
  const color = text.startsWith('#') ? text : `#${text}`;
  return isHexColor(color) ? color.toLowerCase() : undefined;
}

export const DirectoryItemSchema = z.object({
  id: z.string().min(1),
  slug: ProjectSlugSchema,
  title: z.string(),
  category: z.enum(['branding', 'trabalhos']),
  hover: DirectoryHoverSchema,
  /** Opcional (#721): os manifestos de antes do campo e o case sem ano não têm. */
  year: DirectoryYearSchema.optional(),
  /**
   * Cor da fonte da lista no hover deste case (#720): títulos, números, anos e linhas de todos os
   * cases enquanto o fundo dele aparece. Opcional: os manifestos de antes do campo e o case sem cor
   * não têm (no hover dele, a lista fica como antes: letra preta e halo branco). Na página do case,
   * é também a cor dos ícones do canto (#896).
   */
  textColor: HexColorSchema.optional(),
});

export const DirectoryManifestSchema = z.object({
  version: z.literal(1),
  catalog: z.literal('directory'),
  category: z.enum(['branding', 'trabalhos']),
  order: z.array(z.string().min(1)),
  items: z.record(z.string(), DirectoryItemSchema),
});

/**
 * As Colagens gravavam o título da peça no campo `alt` antes da #384. Um manifesto antigo (só com
 * `alt`) é lido com esse valor como `title`; o `alt` em si é descartado, porque o alt da imagem é
 * sempre o título.
 */
function colagensTitleFromAlt(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return value;
  }
  const { alt, ...rest } = value as Record<string, unknown>;
  return rest.title === undefined && alt !== undefined ? { ...rest, title: alt } : rest;
}

/**
 * Peça das Colagens. Sem `z`, `rotation` nem `scale` desde a #305: o grid das janelas (#273) dá
 * a posição, a pilha e o tamanho de cada peça no site. Um manifesto antigo com esses campos
 * continua válido; o schema os descarta, e o admin deixa de gravá-los no próximo save.
 */
export const ColagensItemSchema = z.preprocess(
  colagensTitleFromAlt,
  z
    .object({
      id: z.string().min(1),
      key: MediaKeySchema,
      title: z.string(),
      width: z.number().positive(),
      height: z.number().positive(),
      ext: z.enum(['jpg', 'png', 'webp', 'avif']).optional(),
      /** Derivados ao lado do fallback (#192), mesma regra do Acervo: `colagensFormatsOf`. */
      formats: z.array(ImageFormatSchema).optional(),
      copies: mediaCopiesSchema('colagens/'),
    })
    .refine(copiesMatchImage.check, copiesMatchImage.message)
);

export const ColagensBackgroundSchema = z.preprocess(
  colagensTitleFromAlt,
  z
    .object({
      key: MediaKeySchema,
      title: z.string(),
      width: z.number().positive(),
      height: z.number().positive(),
      ext: z.enum(['jpg', 'png', 'webp', 'avif']).optional(),
      formats: z.array(ImageFormatSchema).optional(),
      copies: mediaCopiesSchema('colagens/'),
    })
    .refine(copiesMatchImage.check, copiesMatchImage.message)
);

/**
 * O objeto de fallback de uma peça das Colagens (#196): a chave como está quando tem extensão (peça
 * antiga do admin); sem extensão (o stem, do ingest ou do admin desde a #196), `<stem>.<ext ?? jpg>`.
 * O site (`listColagensEntries`) e o `db:check` usam esta mesma regra.
 */
export function colagensFallbackKey(key: string, ext: string | undefined): string {
  return /\.[a-z0-9]{2,5}$/i.test(key) ? key : `${key}.${ext ?? 'jpg'}`;
}

/**
 * Derivados de uma peça das Colagens que o site pede (#192). Mesma regra do Acervo: `formats`
 * quando gravado (o upload do admin desde a #196, que grava o stem); sem ele, uma chave com
 * extensão (peça antiga do admin, `colagens/<id>-<stamp>.png`) não tem derivados, e um stem (o
 * ingest) tem os dois. O `db:check --remote` confere que existem: um `<source>` que dá 404 quebra
 * a imagem em vez de cair no `<img>`.
 */
export function colagensFormatsOf(item: {
  key: string;
  formats?: readonly ImageFormat[];
}): readonly ImageFormat[] {
  return archiveFormatsOf(item);
}

export const ColagensManifestSchema = z.object({
  version: z.literal(1),
  catalog: z.literal('colagens'),
  order: z.array(z.string().min(1)),
  items: z.record(z.string(), ColagensItemSchema),
  /** Stage backdrop. Not a draggable piece and not part of `order`. */
  background: ColagensBackgroundSchema.optional(),
});

/**
 * Playlist do player do site (#39). A regra é a de `music-playlist.ts`, escrita à mão e sem zod
 * (#788): o site a refaz no navegador, e o zod sai do JS do cliente. O esquema a usa por
 * `z.custom`, como o `SparklesSchema`, numa leitura só (`readMusicPlaylist` valida e monta a
 * saída): devolve a playlist normalizada (só os campos conhecidos e o `mode` padrão `loop`) ou um
 * issue `custom` com o caminho do campo, que o diagnóstico do `db-client` (#475) mostra. A `key` de
 * cada faixa segue a regra do `MediaKeySchema` (`isSrcsetSafeMediaKey`, com a mesma mensagem).
 */
export const MusicManifestSchema = z
  .custom<MusicManifestInput>()
  .transform((value, ctx): MusicManifest => {
    const read = readMusicPlaylist(value);
    if ('problem' in read) {
      ctx.issues.push({ code: 'custom', input: value, ...read.problem });
      return z.NEVER;
    }
    return read.value;
  });

export const ShowcaseMediaItemSchema = z.object({
  type: z.enum(['image', 'video', 'gif']),
  src: MediaKeySchema,
  /** Ignorado (#384): o alt da mídia é o título do projeto. Opcional para ler manifestos antigos. */
  alt: LocalizedTextSchema.optional(),
  /**
   * Obsoleto (#374): toda mídia do case é de ponta a ponta (#357) e o site não lê o campo.
   * Continua aceito porque documentos antigos no R2 o têm; ingest e admin não o gravam mais.
   */
  fullWidth: z.boolean().optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  formats: z.array(ImageFormatSchema).optional(),
  /**
   * #725: esta mídia e a seguinte formam uma linha de duas, lado a lado no computador (no celular,
   * uma embaixo da outra). Opcional: documento sem o campo continua igual, uma mídia por linha.
   */
  pairWithNext: z.boolean().optional(),
});

type PairableItem = { type: string; pairWithNext?: boolean };

/**
 * O item `index` abre uma linha de duas mídias (#725): é mídia, tem `pairWithNext` e a seguinte
 * existe e também é mídia. É a regra única do par: o schema, o site, o admin e o ingest a usam.
 */
export function pairsWithNext(items: readonly PairableItem[], index: number): boolean {
  const item = items[index];
  const next = items[index + 1];
  return Boolean(item && item.type !== 'text' && item.pairWithNext && next && next.type !== 'text');
}

/**
 * Onde a lista `media` não fecha as linhas de duas mídias (#725), ou `null` quando fecha: quem tem
 * `pairWithNext` precisa de uma mídia logo depois e não pode ser a segunda de outro par (nunca três
 * numa linha). O `ShowcaseCaseSchema` a usa, e por ele o `parseShowcaseCase` do site e do admin
 * (antes de salvar); o índice vira o `path` do erro, para o log apontar o item.
 */
export function showcasePairError(
  media: readonly PairableItem[]
): { index: number; message: string } | null {
  for (const [index, item] of media.entries()) {
    if (item.type === 'text' || !item.pairWithNext) {
      continue;
    }
    if (!pairsWithNext(media, index)) {
      return { index, message: 'pairWithNext precisa de uma mídia logo depois' };
    }
    if (pairsWithNext(media, index - 1)) {
      return { index, message: 'no máximo duas mídias por linha' };
    }
  }
  return null;
}

/**
 * Agrupa os itens do case em linhas (#725): um par vira uma linha de duas mídias; o resto, uma
 * linha de um item só. Espera uma lista já validada por `showcasePairError`.
 */
export function showcaseRows<T extends PairableItem>(items: readonly T[]): T[][] {
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index++) {
    if (pairsWithNext(items, index)) {
      rows.push([items[index], items[index + 1]]);
      index++;
    } else {
      rows.push([items[index]]);
    }
  }
  return rows;
}

/**
 * A parte da linha que cada mídia do par ocupa (#725): a proporção dela (largura ÷ altura), para as
 * duas ficarem com a mesma altura sem corte. Sem as medidas no catálogo, 1: as duas dividem a linha
 * ao meio.
 */
export function showcasePairGrow(media: { width?: number; height?: number }): number {
  return media.width && media.height ? media.width / media.height : 1;
}

/**
 * Limites de caracteres de um bloco de texto do case (#369, decisão do dono de 12/11/2026), em
 * cada idioma: 3.000 no texto e 120 no título. O maior `text` no R2 em 13/11/2026 tem 1.200
 * (fylhas-do-dragao); o dono pediu folga. Um texto sem limite custa CPU no Worker de forma linear
 * (o `split` dos parágrafos e o escape). É a única fonte dos números: o schema e o `maxlength` do
 * admin leem daqui.
 */
export const SHOWCASE_TEXT_MAX_LENGTH = 3000;
export const SHOWCASE_TEXT_TITLE_MAX_LENGTH = 120;

/**
 * Bloco de texto entre as mídias do case (#348, ADR 017). Fica na mesma lista `media`: a ordem da
 * lista é a ordem da página. `title` é opcional (ex.: a ficha técnica do S2 Studio).
 */
export const ShowcaseTextItemSchema = z.object({
  type: z.literal('text'),
  title: localized(z.string().max(SHOWCASE_TEXT_TITLE_MAX_LENGTH)).optional(),
  text: localized(z.string().max(SHOWCASE_TEXT_MAX_LENGTH)),
});

/** Um item da página do case: mídia (imagem, vídeo, gif) ou bloco de texto. */
export const ShowcaseItemSchema = z.discriminatedUnion('type', [
  ShowcaseMediaItemSchema,
  ShowcaseTextItemSchema,
]);

export const ShowcaseCaseSchema = z.object({
  title: localized(z.string().min(1), z.string()),
  slug: ProjectSlugSchema,
  category: z.enum(['branding', 'trabalhos']),
  /**
   * Plano B da descrição de SEO (#348, #385): o texto visível da página vem dos itens `text` de
   * `media`, e a descrição de SEO sai do primeiro deles (`showcaseSeoDescription`).
   */
  description: LocalizedTextSchema.optional(),
  media: z.array(ShowcaseItemSchema).superRefine((media, ctx) => {
    const error = showcasePairError(media);
    if (error) {
      ctx.addIssue({ code: 'custom', message: error.message, path: [error.index] });
    }
  }),
  videoPreview: MediaKeySchema.optional(),
});

/** Translatable fields (ADR 013), for `normalizeLocalized` and the migration. */
export const ARCHIVE_LOCALIZED_PATHS: LocalizedPaths = ['items.*.title', 'items.*.description'];
export const SHOWCASE_LOCALIZED_PATHS: LocalizedPaths = [
  'title',
  'description',
  'media.*.title',
  'media.*.text',
];

export type ArchiveItem = z.infer<typeof ArchiveItemSchema>;
/** Uma cópia menor de uma imagem (#696): largura em px e chave do objeto. */
export type MediaCopy = NonNullable<ArchiveItem['copies']>[number];
export type ArchiveImage = z.infer<typeof ArchiveImageSchema>;
export type ArchiveManifest = z.infer<typeof ArchiveManifestSchema>;
export type DirectoryItem = z.infer<typeof DirectoryItemSchema>;
export type DirectoryManifest = z.infer<typeof DirectoryManifestSchema>;
export type ColagensItem = z.infer<typeof ColagensItemSchema>;
export type ColagensBackground = z.infer<typeof ColagensBackgroundSchema>;
export type ColagensManifest = z.infer<typeof ColagensManifestSchema>;
export type ShowcaseMediaItem = z.infer<typeof ShowcaseMediaItemSchema>;
export type ShowcaseTextItem = z.infer<typeof ShowcaseTextItemSchema>;
export type ShowcaseItem = z.infer<typeof ShowcaseItemSchema>;
export type ShowcaseCase = z.infer<typeof ShowcaseCaseSchema>;
/** Estreita um item do case para mídia (tudo o que não é bloco de texto). */
export function isShowcaseMedia<T extends { type: string }>(
  item: T
): item is Exclude<T, { type: 'text' }> {
  return item.type !== 'text';
}
/**
 * O item vira uma seção da página do case: mídia sempre; bloco de texto só com texto ou título
 * (um bloco recém-criado no admin, vazio, não vira uma tela em branco, #348).
 */
export function isVisibleShowcaseItem(
  item: { type: 'text'; text: string; title?: string } | { type: 'image' | 'video' | 'gif' }
): boolean {
  return item.type !== 'text' || item.text.trim() !== '' || Boolean(item.title?.trim());
}
/** A case read in one locale (`localizeDocument`). */
export type ResolvedShowcaseCase = Resolved<ShowcaseCase>;

function assertOrderIdsExist(
  order: string[],
  items: Record<string, { id: string }>,
  label: string
) {
  for (const id of order) {
    if (!(id in items)) {
      throw new Error(`${label}: order references missing id "${id}"`);
    }
  }
}

function assertItemIdsMatchKeys(items: Record<string, { id: string }>, label: string) {
  for (const [key, item] of Object.entries(items)) {
    if (item.id !== key) {
      throw new Error(`${label}: items["${key}"].id is "${item.id}" (must match key)`);
    }
  }
}

export function parseArchiveManifest(data: unknown): ArchiveManifest {
  const manifest = ArchiveManifestSchema.parse(data);
  assertOrderIdsExist(manifest.order, manifest.items, 'archive');
  assertItemIdsMatchKeys(manifest.items, 'archive');
  return manifest;
}

export function parseDirectoryManifest(data: unknown): DirectoryManifest {
  const manifest = DirectoryManifestSchema.parse(data);
  assertOrderIdsExist(manifest.order, manifest.items, 'directory');
  assertItemIdsMatchKeys(manifest.items, 'directory');
  for (const item of Object.values(manifest.items)) {
    if (item.category !== manifest.category) {
      throw new Error(
        `directory: item "${item.id}" has category "${item.category}" but manifest is "${manifest.category}"`
      );
    }
  }
  return manifest;
}

export function parseColagensManifest(data: unknown): ColagensManifest {
  const manifest = ColagensManifestSchema.parse(data);
  assertOrderIdsExist(manifest.order, manifest.items, 'colagens');
  assertItemIdsMatchKeys(manifest.items, 'colagens');
  return manifest;
}

// A playlist mora em `music-playlist.ts` (#788); os nomes continuam saindo daqui para quem já os usa.
export type {
  MusicManifest,
  MusicManifestInput,
  MusicMode,
  MusicTrack,
} from './music-playlist.ts';
export { parseMusicPlaylist };

/**
 * Manifesto de música para quem grava ou apaga (admin, endpoint de save, scripts do banco): além da
 * playlist, cada faixa mora em `music/` e a `key` termina na extensão de `ext`, como o admin grava
 * (#465). Sem isso, tirar uma faixa com `archive/…` na `key` faria o admin apagar mídia de outra
 * pasta.
 */
export function parseMusicManifest(data: unknown): MusicManifest {
  // Pelo esquema, e não pelo `parseMusicPlaylist`: o `ZodError` leva o caminho do campo ao
  // diagnóstico do `db-client` (#475).
  const manifest = MusicManifestSchema.parse(data);
  for (const track of Object.values(manifest.items)) {
    if (!track.key.startsWith('music/') || !track.key.endsWith(`.${track.ext}`)) {
      throw new Error(
        `music: items["${track.id}"].key "${track.key}" precisa estar em music/ e terminar em .${track.ext}`
      );
    }
  }
  return manifest;
}

export function parseShowcaseCase(data: unknown): ShowcaseCase {
  return ShowcaseCaseSchema.parse(data);
}

/**
 * O céu (`colagem12`) deixou de ser o fundo do palco e virou peça (#34, ADR 010).
 * Manifestos antigos ainda trazem `background`: ele vira um item comum (id =
 * último segmento da chave), no fim da ordem, e o campo sai. Site, admin e
 * ingest leem por aqui, então o próximo save do admin já grava sem `background`.
 */
export function migrateColagensBackground(manifest: ColagensManifest): ColagensManifest {
  const { background, ...rest } = manifest;
  if (!background) {
    return manifest;
  }
  const id = (background.key.split('/').pop() || 'colagem12').replace(/\.[^.]+$/, '');
  if (rest.items[id]) {
    return rest;
  }
  return {
    ...rest,
    order: [...rest.order, id],
    items: {
      ...rest.items,
      [id]: {
        id,
        key: background.key,
        title: background.title,
        width: background.width,
        height: background.height,
        ...(background.ext ? { ext: background.ext } : {}),
        // Os derivados gravados seguem com a peça (#192): o site e o `db:check` leem os mesmos.
        ...(background.formats ? { formats: background.formats } : {}),
        // E as cópias menores (#696): sem elas, a limpeza as daria por órfãs.
        ...(background.copies ? { copies: background.copies } : {}),
      },
    },
  };
}
