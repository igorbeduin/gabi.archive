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
 * Schemas of the two documents introduced by ADR 010: the database index
 * (`catalogs/db.json`) and the site configuration (`catalogs/site.json`).
 *
 * The catalogs and the Showcase cases keep the contracts of ADR 008 / ADR 005;
 * see `schemas.ts`.
 */

/** Caminho relativo ao prefixo `catalogs/`, nunca fora dele (#201): o `db:pull` grava por ele. */
const DbDocumentPathSchema = z.string().refine(isSafeDbDocumentPath, {
  message: 'caminho de documento inválido: relativo a catalogs/, terminado em .json, sem travessia',
});

export const DbDocumentRefSchema = z.object({
  /** Path relative to the `catalogs/` prefix. */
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
  /** Free-form provenance, e.g. `db:ingest` or `admin`. */
  generatedBy: z.string().optional(),
  config: DbDocumentRefSchema,
  catalogs: z.object({
    archive: DbDocumentRefSchema,
    branding: DbDocumentRefSchema,
    trabalhos: DbDocumentRefSchema,
    /**
     * Optional so an index published before colagens still parses.
     * `buildDatabaseIndex` always writes it; `db:pull` falls back to the
     * known document path when the field is absent.
     */
    colagens: DbDocumentRefSchema.optional(),
    /** Site-wide player (#39). Optional for indexes written before it. */
    music: DbDocumentRefSchema.optional(),
  }),
  /** Every Showcase case document, so a build can enumerate without listing the bucket. */
  projects: z.array(DbProjectRefSchema),
  mediaPrefixes: z.array(z.string().min(1)).optional(),
});

/** Imagem do Open Graph: key de mídia ou caminho do site, nunca uma URL de fora (#206). */
export const SiteImageSchema = z.string().refine(isSiteImage, {
  message: 'imagem inválida: key de mídia ou caminho do site (/images/…), sem URL nem travessia',
});

const AboutBlockSchema = z.object({
  kind: z.enum(['paragraph', 'staggered']),
  /** Whole block per locale: a translation rarely breaks into the same lines. */
  lines: LocalizedLinesSchema,
});

const AboutJobSchema = z.object({
  title: LocalizedTextSchema,
  period: LocalizedTextSchema,
  role: LocalizedTextSchema.nullable().optional(),
});

/** Copy shared by `/about` and `/contato`. */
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

export const SiteConfigSchema = z.object({
  version: z.literal(1),
  kind: z.literal('site-config'),
  updatedAt: z.string().optional(),
  site: z.object({
    name: z.string().min(1),
    /** `%s` is replaced by the page title. */
    titleTemplate: localized(z.string().min(1), z.string()),
    description: localized(z.string().min(1), z.string()),
    locale: z.string().min(1),
    author: z.object({
      name: z.string().min(1),
      jobTitle: localized(z.string().min(1), z.string()),
    }),
    /** Storage key or site-relative path of the default Open Graph image (#206). */
    ogImage: SiteImageSchema,
  }),
  about: AboutContentSchema,
});

/** Translatable fields of `site.json` (ADR 013), for `normalizeLocalized` and the migration. */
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
export type SiteConfig = z.infer<typeof SiteConfigSchema>;
/** `site.json` read in one locale (`localizeDocument`). */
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
