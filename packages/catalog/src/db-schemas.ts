import { z } from 'zod';
import { isSafeDbDocumentPath, isSiteImage } from './db-paths.ts';
import type { LocalizedPaths, Resolved } from './locale.ts';
import { LocalizedLinesSchema, LocalizedTextSchema, localized } from './locale-schemas.ts';
import { HexColorSchema, ProjectSlugSchema } from './schemas.ts';
import { parseSparkles, type Sparkles, sparklesError } from './sparkles.ts';

/**
 * Schemas dos dois documentos que o ADR 010 trouxe: o índice do banco
 * (`catalogs/db.json`) e a configuração do site (`catalogs/site.json`).
 *
 * Os catálogos e os cases do Showcase seguem os contratos do ADR 008 / ADR 005;
 * ver `schemas.ts`.
 */

/** Caminho relativo ao prefixo `catalogs/`, nunca fora dele (#201): o `db:pull` grava por ele. */
const DbDocumentPathSchema = z.string().refine(isSafeDbDocumentPath, {
  message: 'caminho de documento inválido: relativo a catalogs/, terminado em .json, sem travessia',
});

export const DbDocumentRefSchema = z.object({
  /** Caminho relativo ao prefixo `catalogs/`. */
  path: DbDocumentPathSchema,
  count: z.number().int().nonnegative().optional(),
  updatedAt: z.string().optional(),
});

export const DbProjectRefSchema = z.object({
  slug: ProjectSlugSchema,
  category: z.enum(['branding', 'trabalhos']),
  path: DbDocumentPathSchema,
  title: z.string().optional(),
  updatedAt: z.string().optional(),
});

export const DatabaseIndexSchema = z.object({
  version: z.literal(1),
  kind: z.literal('gabi-archive-db'),
  generatedAt: z.string().min(1),
  /** Procedência em texto livre, ex.: `db:ingest` ou `admin`. */
  generatedBy: z.string().optional(),
  config: DbDocumentRefSchema,
  catalogs: z.object({
    archive: DbDocumentRefSchema,
    branding: DbDocumentRefSchema,
    trabalhos: DbDocumentRefSchema,
    /**
     * Opcional para um índice publicado antes das colagens continuar válido.
     * O `buildDatabaseIndex` sempre o escreve; sem o campo, o `db:pull` usa o
     * caminho conhecido do documento.
     */
    colagens: DbDocumentRefSchema.optional(),
    /** Player do site (#39). Opcional para os índices escritos antes dele. */
    music: DbDocumentRefSchema.optional(),
  }),
  /** Todo documento de case do Showcase, para enumerar sem listar o bucket. */
  projects: z.array(DbProjectRefSchema),
  mediaPrefixes: z.array(z.string().min(1)).optional(),
});

/** Imagem do Open Graph: key de mídia ou caminho do site, nunca uma URL de fora (#206). */
export const SiteImageSchema = z.string().refine(isSiteImage, {
  message: 'imagem inválida: key de mídia ou caminho do site (/images/…), sem URL nem travessia',
});

const AboutBlockSchema = z.object({
  kind: z.enum(['paragraph', 'staggered']),
  /** O bloco inteiro por idioma: uma tradução raramente quebra nas mesmas linhas. */
  lines: LocalizedLinesSchema,
});

const AboutJobSchema = z.object({
  title: LocalizedTextSchema,
  period: LocalizedTextSchema,
  role: LocalizedTextSchema.nullable().optional(),
});

/**
 * Máximo de clientes na página Sobre (#596, decisão do dono na #468): 42 é o que cabe em duas
 * colunas acima do rodapé no pior caso, 1920 × 1080, com os nomes de hoje (medido em 20/11/2026;
 * em telas mais altas que 16:9 cabe mais). O admin desliga o "Adicionar cliente" e recusa o save
 * acima dele; `apps/web/src/lib/about-clients.ts` o reexporta para o E2E que mede o layout.
 * O schema também o impõe (#625): a produção tinha 23 clientes na contagem do dono (07/12/2026).
 * Como um `site.json` inválido derruba o site inteiro (#475), um documento acima dele dá 503 em
 * todas as páginas e o admin não o abre: o conserto é a Reserva (`docs/deploy/media-database.md`).
 */
export const ABOUT_CLIENTS_MAX = 42;

/** Texto comum a `/about` e `/contato`. */
export const AboutContentSchema = z.object({
  manifesto: z.array(AboutBlockSchema),
  clients: z.array(LocalizedTextSchema).max(ABOUT_CLIENTS_MAX),
  branding: z.array(LocalizedTextSchema),
  trajectory: z.array(AboutJobSchema),
  footer: z.object({
    location: LocalizedTextSchema,
    role: LocalizedTextSchema,
  }),
});

/** Link de contato: só `https:`, porque o site o põe num `href` (#266, invariante 5 do AGENTS.md). */
export function isHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    // Sem usuário, senha nem porta: o `href` mostra exatamente o site.
    return (
      url.protocol === 'https:' && !url.username && !url.password && !url.port && !/\s/.test(value)
    );
  } catch {
    return false;
  }
}

const HttpsUrlSchema = z.string().refine(isHttpsUrl, { message: 'link inválido: use https://…' });

/**
 * E-mail de contato: vira `mailto:`, então só a lista branca de caracteres. Sem `%`, `,`, `?`
 * nem `#`, que no `mailto:` acrescentam destinatário ou parâmetro escondido.
 */
export const CONTACT_EMAIL_PATTERN = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** Instagram de contato: a `/contato` chama o link de "Instagram", então ele tem de ser do Instagram mesmo. */
export function isInstagramUrl(value: string): boolean {
  return (
    isHttpsUrl(value) && ['instagram.com', 'www.instagram.com'].includes(new URL(value).hostname)
  );
}

const InstagramUrlSchema = z.string().refine(isInstagramUrl, {
  message: 'link inválido: use https://instagram.com/…',
});

/**
 * Máximo de contatos da `/contato` (#630; 7 desde a #714, decisão do dono em 04/12/2026): os
 * Instagrams e o e-mail preenchidos mais os sites, um link cada, com ou sem mais de um Instagram.
 * Com até 7 links a "diagonal alternada" da página (`contactLinksLayout` de
 * `apps/web/src/lib/contact-layout.ts`) não encurta o espaço de nenhum rótulo: os padrões fixos mais
 * longos ("Instagram do archive", "Studio Instagram") e qualquer rótulo do admin de até
 * `CONTACT_SITE_LABEL_MAX` caracteres ficam com a letra acima do piso de 70 % da do PDF e sem
 * reticências em todas as telas do E2E (`contato-variants.spec.ts`). A partir de 8 links a diagonal
 * encurta as posições pares: com 8, os padrões fixos mais longos já ficam abaixo de 70 % (era o
 * limite de 7 com mais de um Instagram, #630); com 9, um rótulo de 12 caracteres cai para 54,7 % e
 * 12 letras largas saem cortadas (medido em 04/12/2026). Por isso o máximo de 9 (#630) e o de 7 com
 * mais de um Instagram viraram um só.
 *
 * O admin desliga o "Adicionar site" e recusa o save acima dele. O schema não o impõe: um
 * `site.json` inválido derruba o site inteiro (#475). Um `site.json` de antes, com 8 ou 9 links,
 * continua no ar com todos eles: a página os distribui como antes (`MAX_GUARANTEED_LINKS`, 9), e os
 * rótulos de site dele têm no máximo os 9 caracteres do limite anterior. Só o próximo save pelo
 * admin exige tirar links.
 */
export const CONTACT_LINKS_MAX = 7;

/**
 * Máximo de caracteres de todo rótulo de contato, contados como o site os conta (`labelFit` de
 * `apps/web/src/lib/contact-layout.ts`, por caractere Unicode): o de cada site (#630) e os
 * editáveis dos Instagrams e do e-mail (#714), em PT e EN. Era 9, o maior que cabia nas posições
 * que a diagonal encurta com 9 links; o dono o subiu para 12 em 04/12/2026 (#714), para caber o
 * Instagram pessoal, "@s2gabbriela", junto com o máximo de 7 links (`CONTACT_LINKS_MAX`), e para
 * 14 em 08/12/2026 (#779), para caber o do estúdio, "@s2studio_____" (com 5 sublinhados). Com 7
 * links, os rótulos reais de até 14 caracteres ("@s2studio_____", "@s2gabbriela", "MOMENTO
 * DESIGN", "MAMÃE ESTUDIOS", "WOMEN WHO MAKE") ficam inteiros e sem encostar, com a letra entre
 * 81,0 % e 83,2 % da do PDF no quadro, em todas as telas do E2E; com 2 a 6 links, entre 89,9 % e
 * 100 %. O admin avisa e recusa o save acima dele; o schema não o impõe, pelo mesmo motivo do
 * limite acima.
 *
 * Letras largas (#745): o layout mede cada rótulo pelos glifos da Archivo Narrow (`labelWidth` de
 * `apps/web/src/lib/contact-layout.ts`). Com 7 links todos com 14 "W", 14 "M" ou 14 "%", tudo fica
 * inteiro, sem encostar e com a letra no piso de 70 % ou acima (14 "W": 70,9 %, medido em
 * 08/12/2026). Com 2 a 6 links, ou com o rótulo largo só no 1º link, a letra desse rótulo cai até
 * 64,0 % (14 "W"; 14 "%": 68,4 %; 14 "M" fica em 73,6 %), porque a vaga do 1º link é limitada pela
 * borda direita do quadro. Decisão do dono (09/12/2026, #779): por ora valem só os links reais,
 * que ficam acima do piso; se entrarem links novos, o caso das letras largas volta a ser pensado.
 */
export const CONTACT_SITE_LABEL_MAX = 14;

/**
 * Rótulo editável de um Instagram ou do e-mail na `/contato` (#714), em PT e EN (ADR 013). Ausente
 * ou vazio, a página usa o rótulo padrão do idioma (`contactPage` de `apps/web/src/lib/i18n.ts`); EN
 * vazio cai no PT, como todo campo traduzível. Opcional: o `site.json` de antes dele continua válido,
 * e o site e o admin anteriores, que não o conhecem, o descartam na leitura em vez de recusar o
 * documento. O limite de caracteres (`CONTACT_SITE_LABEL_MAX`) fica no admin, como o do site.
 */
const ContactLabelSchema = LocalizedTextSchema.optional();

/**
 * Contatos do site, mostrados na `/contato` (#266, #540). Vazio = o site não mostra o link.
 * Opcional para o `site.json` publicado antes dele continuar válido.
 */
export const ContactSchema = z.object({
  email: z.union([
    z.literal(''),
    z.string().regex(CONTACT_EMAIL_PATTERN, { message: 'e-mail inválido' }),
  ]),
  instagram: z.union([z.literal(''), InstagramUrlSchema]),
  studioInstagram: z.union([z.literal(''), InstagramUrlSchema]),
  /** Instagram do archive (#288): veio depois dos outros, então o `site.json` sem ele lê `''`. */
  archiveInstagram: z.union([z.literal(''), InstagramUrlSchema]).default(''),
  /** Outros sites da Gabi, na ordem em que aparecem. O rótulo é um nome: não se traduz. */
  sites: z.array(z.object({ label: z.string().trim().min(1), url: HttpsUrlSchema })),
  /** Rótulos dos links acima na `/contato` (#714); sem eles, os padrões do site. */
  instagramLabel: ContactLabelSchema,
  archiveInstagramLabel: ContactLabelSchema,
  studioInstagramLabel: ContactLabelSchema,
  emailLabel: ContactLabelSchema,
});

/**
 * Campo `colors` do `site.json`. Tudo opcional: o documento de antes dele continua válido, e o site
 * e o admin anteriores, que não o conhecem, o descartam na leitura. Só hex de 6 algarismos (#720):
 * o valor vai para uma variável CSS. O contraste mínimo fica no admin e na Function de escrita, não
 * no schema: um documento fora dele derrubaria o site inteiro (#475).
 */
export const SiteColorsSchema = z.object({
  about: HexColorSchema.optional(),
  archive: HexColorSchema.optional(),
  colagens: HexColorSchema.optional(),
  branding: HexColorSchema.optional(),
  trabalhos: HexColorSchema.optional(),
  contato: HexColorSchema.optional(),
  /** Bandejas do /colagens; sem valor, a cor do About. Não leva letra: sem contraste mínimo. */
  colagensTray: HexColorSchema.optional(),
});

export type SiteColors = z.infer<typeof SiteColorsSchema>;

/** Brilhinhos (#770): a regra escrita à mão de `sparkles.ts`, normalizada (hex em minúsculas). */
const SparklesSchema = z
  .custom<Sparkles>((value) => sparklesError(value) === null)
  .transform((value) => parseSparkles(value) as Sparkles);

export const SiteConfigSchema = z.object({
  version: z.literal(1),
  kind: z.literal('site-config'),
  updatedAt: z.string().optional(),
  site: z.object({
    name: z.string().min(1),
    /** O `%s` vira o título da página. */
    titleTemplate: localized(z.string().min(1), z.string()),
    description: localized(z.string().min(1), z.string()),
    locale: z.string().min(1),
    author: z.object({
      name: z.string().min(1),
      jobTitle: localized(z.string().min(1), z.string()),
    }),
    /** Key de mídia ou caminho do site da imagem padrão do Open Graph (#206). */
    ogImage: SiteImageSchema,
  }),
  about: AboutContentSchema,
  contact: ContactSchema.optional(),
  /** Cores do menu da Home e das bandejas do /colagens (#748); sem elas, a paleta da #702. */
  colors: SiteColorsSchema.optional(),
  /**
   * Brilhinhos (#770): cores e tamanhos do rastro e das explosões; sem eles, o rosa misturado. Um
   * valor fora da regra (`sparklesError`) vira `undefined` na leitura, em vez de derrubar o site
   * inteiro (#475): o site cai no padrão. A Function do admin recusa o PUT antes do parse
   * (`apps/admin/functions/api/config/site.ts`), então um valor inválido nunca é gravado.
   * Opcional: o `site.json` de antes dele continua válido, e o site e o admin anteriores, que não o
   * conhecem, o descartam na leitura. Por isso um save pelo admin antigo apaga o campo em silêncio:
   * promova o admin antes de a Gabi editar os brilhinhos (expandir primeiro, em
   * `docs/deploy/media-database.md`).
   */
  sparkles: SparklesSchema.optional().catch(undefined),
});

/** Campos traduzíveis do `site.json` (ADR 013), para o `normalizeLocalized` e a migração. */
export const SITE_LOCALIZED_PATHS: LocalizedPaths = [
  'site.titleTemplate',
  'site.description',
  'site.author.jobTitle',
  'about.manifesto.*.lines',
  'about.clients.*',
  'about.branding.*',
  'about.trajectory.*.title',
  'about.trajectory.*.period',
  'about.trajectory.*.role',
  'about.footer.location',
  'about.footer.role',
  'contact.instagramLabel',
  'contact.archiveInstagramLabel',
  'contact.studioInstagramLabel',
  'contact.emailLabel',
];

export type DbDocumentRef = z.infer<typeof DbDocumentRefSchema>;
export type DbProjectRef = z.infer<typeof DbProjectRefSchema>;
export type DatabaseIndex = z.infer<typeof DatabaseIndexSchema>;
export type AboutContent = z.infer<typeof AboutContentSchema>;
export type ContactInfo = z.infer<typeof ContactSchema>;
export type SiteConfig = z.infer<typeof SiteConfigSchema>;
/** O `site.json` lido num idioma (`localizeDocument`). */
export type ResolvedSiteConfig = Resolved<SiteConfig>;

export function parseDatabaseIndex(data: unknown): DatabaseIndex {
  const index = DatabaseIndexSchema.parse(data);
  const seen = new Set<string>();
  for (const project of index.projects) {
    if (seen.has(project.slug)) {
      throw new Error(`db: duplicate project slug "${project.slug}"`);
    }
    seen.add(project.slug);
  }
  return index;
}

export function parseSiteConfig(data: unknown): SiteConfig {
  return SiteConfigSchema.parse(data);
}
