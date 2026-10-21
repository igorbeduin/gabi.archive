import type { ShowcaseCase } from '@gabi/catalog';

/**
 * Gravações do save de uma board de Directory (Branding / Trabalhos), depois
 * que o manifesto já foi aceito pelo R2 (#62).
 *
 * Uma falha num case não interrompe os outros, e o `db.json` é reindexado
 * mesmo assim: o índice nunca fica atrás do manifesto que já está no bucket.
 */
export type DirectoryWrites = {
  putShowcase: (slug: string, showcase: ShowcaseCase) => Promise<unknown>;
  deleteShowcase: (slug: string) => Promise<unknown>;
  reindexDatabase: () => Promise<unknown>;
};

export type DirectorySaveResult = {
  /** Slugs cujo case não foi gravado. */
  failedPuts: string[];
  /** Slugs cujo case removido continua no bucket. */
  failedDeletes: string[];
  reindexFailed: boolean;
};

/** `showcases` na ordem da listagem (um Map preserva a ordem de inserção). */
export async function writeDirectoryCases(
  writes: DirectoryWrites,
  showcases: ReadonlyMap<string, ShowcaseCase>,
  deletes: Iterable<string>
): Promise<DirectorySaveResult> {
  const failedPuts: string[] = [];
  const failedDeletes: string[] = [];

  for (const [slug, showcase] of showcases) {
    try {
      await writes.putShowcase(slug, showcase);
    } catch (err) {
      console.error(`save: case ${slug} não gravado`, err);
      failedPuts.push(slug);
    }
  }

  for (const slug of deletes) {
    try {
      await writes.deleteShowcase(slug);
    } catch (err) {
      console.error(`save: case ${slug} não removido`, err);
      failedDeletes.push(slug);
    }
  }

  let reindexFailed = false;
  try {
    await writes.reindexDatabase();
  } catch (err) {
    console.error('save: reindex falhou', err);
    reindexFailed = true;
  }

  return { failedPuts, failedDeletes, reindexFailed };
}

export function isCleanSave(result: DirectorySaveResult): boolean {
  return (
    result.failedPuts.length === 0 && result.failedDeletes.length === 0 && !result.reindexFailed
  );
}

/** Mensagem do toast quando algo do save não foi para o bucket. */
export function partialSaveMessage(result: DirectorySaveResult): string {
  const parts: string[] = [];
  if (result.failedPuts.length > 0) {
    parts.push(`cases não gravados: ${result.failedPuts.join(', ')}`);
  }
  if (result.failedDeletes.length > 0) {
    parts.push(`cases não removidos: ${result.failedDeletes.join(', ')}`);
  }
  if (result.reindexFailed) {
    parts.push('o índice (db.json) não foi atualizado');
  }
  return `Lista salva, mas ${parts.join('; ')}. Salve de novo para tentar.`;
}
