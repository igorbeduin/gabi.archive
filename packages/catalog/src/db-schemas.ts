import { z } from 'zod';
import { isSafeDbDocumentPath, isSiteImage } from './db-paths.ts';
import {
  LocalizedLinesSchema,
  type LocalizedPaths,
  LocalizedTextSchema,
  localized,
  type Resolved,
} from './locale.ts';
import { ProjectSlugSchema } from './schemas.ts';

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
 * O schema não o impõe: um `site.json` inválido derruba o site inteiro (#475), e a contagem da
 * produção ainda não foi conferida.
 */
export const ABOUT_CLIENTS_MAX = 42;

/** Texto comum a `/about` e `/contato`. */
export const AboutContentSchema = z.object({
  manifesto: z.array(AboutBlockSchema),
  clients: z.array(LocalizedTextSchema),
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
 * Máximo de contatos da `/contato` (#630, decisão do dono na #627): os Instagrams e o e-mail
 * preenchidos mais os sites, um link cada. Até 9 links, a "diagonal alternada" da página
 * (`MAX_GUARANTEED_LINKS` de `apps/web/src/lib/contact-layout.ts`) garante que nenhum encosta no
 * vizinho em nenhuma tela; acima disso os passos encolhem. O admin desliga o "Adicionar site" e
 * recusa o save acima dele. O schema não o impõe: um `site.json` inválido derruba o site inteiro
 * (#475), e o site continua mostrando o que o banco tiver.
 */
export const CONTACT_LINKS_MAX = 9;

/**
 * Máximo de contatos da `/contato` com mais de um Instagram preenchido (#630, decisão do dono em
 * 25/11/2026). Os rótulos fixos "Instagram do archive" e "Instagram do estúdio" (em inglês,
 * "Archive Instagram" e "Studio Instagram") caem nas primeiras posições. Com 6 e 7 links a letra
 * de todos já diminui, mas fica acima do piso (90 % e 79 % da do PDF); a partir de 8 links a
 * diagonal encurta o rótulo da 2ª posição e a letra dele cai abaixo de 70 %. Medido em
 * 25/11/2026 no E2E da `/contato` (`contato-variants.spec.ts`), em pt e en: o maior total em que os
 * rótulos fixos ficam com a letra em pelo menos 70 % e sem reticências em todas as telas testadas,
 * com qualquer combinação de dois ou três Instagrams. O schema não o impõe, como o de cima.
 */
export const CONTACT_LINKS_MAX_INSTAGRAMS = 7;

/** Máximo de contatos para `instagrams` Instagrams preenchidos (#630). */
export function contactLinksLimit(instagrams: number): number {
  return instagrams > 1 ? CONTACT_LINKS_MAX_INSTAGRAMS : CONTACT_LINKS_MAX;
}

/**
 * Máximo de caracteres do rótulo de um site do contato (#630), contados como o site os conta
 * (`labelFit` de `apps/web/src/lib/contact-layout.ts`, por caractere Unicode). Medido em 25/11/2026
 * no E2E da `/contato` (`contato-variants.spec.ts`): o maior rótulo que, com `CONTACT_LINKS_MAX`
 * links, fica com a letra em pelo menos 70 % da do PDF e sem reticências em todas as telas testadas.
 * Com 10 caracteres a letra já cai para 65,7 %. O dono escolheu 9 em 25/11/2026, entre 9, 13 e 16,
 * vendo as capturas. O admin avisa e recusa o save acima dele; o schema não o impõe, pelo mesmo
 * motivo do limite acima.
 */
export const CONTACT_SITE_LABEL_MAX = 9;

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
});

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
