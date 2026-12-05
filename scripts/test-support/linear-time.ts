// Prova de tempo linear que não depende da carga da máquina (#746).
//
// Um teto fixo em milissegundos reprova com a máquina ocupada (load average de 10 a 14: o
// `trailingTermStart` levou 215 ms contra um teto de 100 ms) e, folgado demais, deixa de pegar a
// volta do quadrático. Aqui o teste compara a função com ela mesma: `factor` chamadas com uma
// entrada de tamanho `size` contra uma chamada com uma entrada `factor` vezes maior. O trabalho
// total é o mesmo, então a razão fica perto de 1 se a função é linear e perto de `factor` se é
// quadrática (mais, se é exponencial). As duas medidas se alternam e vale o menor tempo de cada
// uma: a carga atrasa as duas igual, e uma pausa do sistema numa rodada não conta.
//
// Só sintaxe que o Node apaga sozinho (sem `enum` etc.): os testes do `node --test` importam este
// arquivo direto, sem compilação.

/** Quantas rodadas de cada medida; vale o menor tempo. */
const RUNS = 7;

/** Tempo, em ms, de uma chamada de `run`. */
function timed(run: () => void): number {
  const started = performance.now();
  run();
  return performance.now() - started;
}

/**
 * Razão entre o tempo de uma chamada com a entrada `factor` vezes maior e o de `factor` chamadas
 * com a entrada de tamanho `size`. `prepare(n)` monta a entrada de tamanho `n` (fora da medida) e
 * devolve o que medir. Linear: perto de 1. Quadrática: perto de `factor`.
 */
export function growthRatio(
  prepare: (size: number) => () => void,
  size: number,
  factor = 10
): number {
  const small = prepare(size);
  const big = prepare(size * factor);
  const smallBatch = () => {
    for (let call = 0; call < factor; call += 1) {
      small();
    }
  };
  let smallMs = Number.POSITIVE_INFINITY;
  let bigMs = Number.POSITIVE_INFINITY;
  for (let run = 0; run < RUNS; run += 1) {
    smallMs = Math.min(smallMs, timed(smallBatch));
    bigMs = Math.min(bigMs, timed(big));
  }
  // O relógio pode dar 0 numa medida muito curta: o piso evita dividir por zero.
  return bigMs / Math.max(smallMs, 1e-3);
}

/**
 * Teto da razão para uma função linear com `factor` 10. Quadrática dá perto de 10; linear, perto
 * de 1. O teto fica no meio, longe dos dois.
 */
export const LINEAR_RATIO_MAX = 3;
