import type { ShowcaseCase } from '@gabi/catalog';
import { indexUpdateReason } from './index-update';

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
  /** Slugs cujo case removido continua no bucket porque o DELETE falhou. */
  failedDeletes: string[];
  /**
   * Slugs antigos segurados de propósito (#462): o case do slug novo não foi gravado, então o
   * antigo fica no bucket. Não é um DELETE que falhou e o toast não o lista como tal (#590).
   */
  heldDeletes: string[];
  /** Por que o `db.json` não foi atualizado, ou `null` quando foi (#204). */
  reindexError: string | null;
};

/**
 * `showcases` na ordem da listagem (um Map preserva a ordem de inserção). `replacedBy` liga o
 * slug antigo de um projeto ao novo (#462): o case antigo não sai do bucket se o novo não foi
 * gravado, e fica em `heldDeletes` (na fila do próximo save).
 */
export async function writeDirectoryCases(
  writes: DirectoryWrites,
  showcases: ReadonlyMap<string, ShowcaseCase>,
  deletes: Iterable<string>,
  replacedBy: ReadonlyMap<string, string> = new Map()
): Promise<DirectorySaveResult> {
  const failedPuts: string[] = [];
  const failedDeletes: string[] = [];
  const heldDeletes: string[] = [];

  for (const [slug, showcase] of showcases) {
    try {
      await writes.putShowcase(slug, showcase);
    } catch (err) {
      console.error(`save: case ${slug} não gravado`, err);
      failedPuts.push(slug);
    }
  }

  for (const slug of deletes) {
    const next = replacedBy.get(slug);
    if (next !== undefined && failedPuts.includes(next)) {
      heldDeletes.push(slug);
      continue;
    }
    try {
      await writes.deleteShowcase(slug);
    } catch (err) {
      console.error(`save: case ${slug} não removido`, err);
      failedDeletes.push(slug);
    }
  }

  let reindexError: string | null = null;
  try {
    await writes.reindexDatabase();
  } catch (err) {
    console.error('save: reindex falhou', err);
    reindexError = indexUpdateReason(err);
  }

  return { failedPuts, failedDeletes, heldDeletes, reindexError };
}

export function isCleanSave(result: DirectorySaveResult): boolean {
  return (
    result.failedPuts.length === 0 &&
    result.failedDeletes.length === 0 &&
    result.heldDeletes.length === 0 &&
    result.reindexError === null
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
  if (result.reindexError !== null) {
    parts.push(`o índice (db.json) não foi atualizado: ${result.reindexError}`);
  }
  return `Lista salva, mas ${parts.join('; ')}. Salve de novo para tentar.`;
}

/** Case listado que estava inválido no bucket ao abrir a board (#215). */
export type InvalidCase = { slug: string; reason: string };

/** O primeiro problema de um `ZodError` (`media.0.key: …`), ou a mensagem do erro. */
export function invalidCaseReason(err: unknown): string {
  const issue = (err as { issues?: { path?: PropertyKey[]; message?: string }[] }).issues?.[0];
  if (issue?.message) {
    const path = (issue.path ?? []).map(String).join('.');
    return path ? `${path}: ${issue.message}` : issue.message;
  }
  const message = err instanceof Error ? err.message : String(err);
  return message || 'documento fora do formato';
}

/** Aviso da board: salvar grava um case vazio (válido) no lugar de cada inválido. */
export function invalidCasesNotice(invalid: readonly InvalidCase[]): string {
  return invalid
    .map(
      ({ slug, reason }) =>
        `O case de ${slug} estava inválido (${reason}); salvar recria um case vazio.`
    )
    .join(' ');
}
