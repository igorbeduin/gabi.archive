/**
 * Sorteio da amostra do RUM (#161, ADR 015), separado do cliente (#550): o script do layout sorteia
 * a visita antes de baixar o `rum-client`. Fora da amostra (a maioria das visitas) e com o RUM
 * desligado, o cliente e o que ele importa nem são baixados.
 */

/** Lê a amostragem do `<html>` (`data-rum-sample`), entre 0 e 1, ou `null` sem ela. */
export function rumSampleOf(root: HTMLElement): number | null {
  const raw = root.dataset.rumSample;
  if (raw === undefined) {
    return null;
  }
  const sample = Number(raw);
  return Number.isFinite(sample) ? Math.min(Math.max(sample, 0), 1) : null;
}

/**
 * Sorteia a visita: `true` quando ela cai na amostra (o `installRum` recebe este resultado, sem
 * sortear de novo), `false` fora dela e com o RUM desligado.
 */
export function drawRumVisit(root: HTMLElement, random: () => number = Math.random): boolean {
  const sample = rumSampleOf(root);
  return sample !== null && random() < sample;
}
