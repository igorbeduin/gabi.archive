import { type MediaState, mediaObjectKeys } from '../media-objects.ts';

/**
 * O que o `--prune` do ingest pode apagar (#696): só o que nenhum documento do estado publicado usa,
 * a mesma conferência do `POST /api/media/prune` do admin. Um plano só conhece o próprio catálogo:
 * sem esta trava, uma chave que saiu do Acervo e que o `site.json` (o `ogImage`) ou outro catálogo
 * ainda cita seria apagada.
 */
export function splitDroppedKeys(
  dropped: readonly string[],
  published: MediaState
): { prune: string[]; kept: string[] } {
  const live = mediaObjectKeys(published);
  return {
    prune: dropped.filter((key) => !live.has(key)),
    kept: dropped.filter((key) => live.has(key)),
  };
}
