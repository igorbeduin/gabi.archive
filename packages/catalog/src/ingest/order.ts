/** Ordem dos manifestos no ingest (#408): o que o admin arrumou no R2 sobrevive. */

/** Posição de cada id em `previous.order`; id que não estava lá dá `Infinity`. */
export function previousPositions(previous: { order: string[] } | undefined) {
  const positions = new Map((previous?.order ?? []).map((id, index) => [id, index]));
  return (id: string) => positions.get(id) ?? Number.POSITIVE_INFINITY;
}

/**
 * Compara chaves de ordenação em sequência; `0` quando todas empatam. Compara
 * em vez de subtrair: `Infinity - Infinity` dá `NaN`, e o `sort` fica indefinido.
 */
export function comparePositions(left: number[], right: number[]): number {
  for (let index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) {
      return left[index] < right[index] ? -1 : 1;
    }
  }
  return 0;
}
