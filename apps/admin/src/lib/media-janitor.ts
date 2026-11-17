import { type MediaState, mediaObjectKeys } from '@gabi/catalog';
import type { PruneResult } from '@lib/admin-api';

/**
 * Apaga do bucket a mídia que uma board removeu ou trocou (#60). O admin é
 * o dono do ciclo de vida das mídias; o site lê o banco em runtime, então
 * nada no ar depende de uma chave que saiu do documento salvo.
 *
 * Conhece as chaves do último estado salvo mais os uploads da sessão (um
 * arquivo enviado e trocado antes do save também sai). Só roda **depois** do
 * save; o servidor confere de novo a referência no bucket antes de apagar.
 * O que falhar fica guardado e é tentado no próximo save.
 */
export type MediaJanitor = {
  /** Estado carregado do R2 (ou salvo): o ponto de partida. */
  reset(state: MediaState): void;
  /** Objeto enviado nesta sessão (com os derivados possíveis do mesmo stem). */
  track(key: string): void;
  /**
   * Depois de um save bem-sucedido: apaga o que nem `state` (o documento gravado) nem `current`
   * (o que o quadro tem agora, com um upload que terminou durante o save, #461) usa. Devolve o que
   * ficou.
   */
  afterSave(state: MediaState, current?: MediaState): Promise<string[]>;
};

const STILL = /\.(jpe?g|png|webp|avif)$/i;

/** `prune` é o `pruneMedia` do `admin-api` (injetado para os testes). */
export function createMediaJanitor(prune: (keys: string[]) => Promise<PruneResult>): MediaJanitor {
  let known = new Set<string>();

  return {
    reset(state) {
      known = mediaObjectKeys(state);
    },
    track(key) {
      known.add(key);
      if (STILL.test(key)) {
        const stem = key.replace(/\.[^/.]+$/, '');
        known.add(`${stem}.webp`);
        known.add(`${stem}.avif`);
      }
    },
    async afterSave(state, current) {
      const live = mediaObjectKeys(state);
      for (const key of current ? mediaObjectKeys(current) : []) {
        live.add(key);
      }
      const candidates = [...known].filter((key) => !live.has(key)).sort();
      let failed: string[] = [];
      if (candidates.length > 0) {
        try {
          failed = (await prune(candidates)).failed;
        } catch {
          failed = candidates;
        }
      }
      known = new Set([...live, ...failed]);
      return failed;
    },
  };
}
