/**
 * O `db.json` depois de um save (#204). O documento da board já foi aceito pelo R2 quando o
 * reindex roda; se ele falhar, a pessoa precisa saber que a lista foi salva, que o índice não
 * mudou e por quê (por exemplo, outro catálogo inválido no bucket).
 */
export function indexUpdateReason(err: unknown): string {
  return err instanceof Error && err.message ? err.message : 'erro desconhecido';
}

export function indexNotUpdatedMessage(reason: string): string {
  return `Lista salva, mas o índice (db.json) não foi atualizado: ${reason}. Salve de novo para tentar.`;
}

/** Reindexa depois de um save; na falha, lança com a mensagem completa para o toast. */
export async function reindexAfterSave(reindex: () => Promise<unknown>): Promise<void> {
  try {
    await reindex();
  } catch (err) {
    console.error('save: reindex falhou', err);
    throw new Error(indexNotUpdatedMessage(indexUpdateReason(err)));
  }
}
