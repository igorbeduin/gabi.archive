import { z } from 'zod';

/** One file found under a source folder (`archive/` or `projetos/`). */
export type SourceFile = {
  /** Path relative to the source root, always with `/` separators. */
  relPath: string;
  fileName: string;
  /** Measured by the CLI; missing for formats it cannot probe. */
  width?: number;
  height?: number;
};

/**
 * One object to write to the bucket. `copy` uploads the bytes untouched;
 * `encode` re-encodes the source into the format of `key`.
 */
export type PlannedAsset = {
  source: string;
  key: string;
  action: 'copy' | 'encode';
};

export const ArchiveSidecarSchema = z.object({
  /**
   * Nomes de arquivo (ou ids) na ordem de exibição; vence a ordem do R2. Os que ficam de
   * fora vêm depois, na ordem anterior do R2 e, para os novos, na ordem natural (#408).
   */
  order: z.array(z.string().min(1)).optional(),
  items: z
    .record(
      z.string(),
      z.object({
        id: z.string().min(1).optional(),
        title: z.string().optional(),
        date: z.string().optional(),
        client: z.string().optional(),
      })
    )
    .optional(),
});

export const ProjectMetaSchema = z.object({
  title: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  category: z.enum(['branding', 'trabalhos']).optional(),
  description: z.string().optional(),
  /** Manual position in the listing; also read from a `01-` folder prefix. */
  order: z.number().optional(),
  /** File name used as the listing hover background. */
  cover: z.string().min(1).optional(),
  /** When present, dictates which files become the page and in which order. */
  media: z
    .array(
      z.object({
        file: z.string().min(1),
        /** Obsoleto (#374): aceito em `projeto.json` antigo e ignorado; toda mídia é de ponta a ponta (#357). */
        fullWidth: z.boolean().optional(),
      })
    )
    .optional(),
  /** Keeps the folder in place without publishing it. */
  hidden: z.boolean().optional(),
});

export type ArchiveSidecar = z.infer<typeof ArchiveSidecarSchema>;
export type ProjectMeta = z.infer<typeof ProjectMetaSchema>;

export function parseArchiveSidecar(data: unknown): ArchiveSidecar {
  return ArchiveSidecarSchema.parse(data);
}

export function parseProjectMeta(data: unknown): ProjectMeta {
  return ProjectMetaSchema.parse(data);
}
