/**
 * `srcset` com as cópias menores de uma imagem (#696): as cópias, da menor para a maior, e o
 * arquivo inteiro por último, com a largura real da peça. O arquivo inteiro fecha a lista para o
 * navegador nunca ampliar uma cópia quando a tela pede mais do que ela tem.
 */
type Candidate = { src: string; width: number };

/** `undefined` quando a peça não tem cópia menor que ela: o markup fica como sem o campo. */
export function copiesSrcset(
  copies: readonly Candidate[] | undefined,
  full: { src: string; width: number | undefined }
): string | undefined {
  const { src, width } = full;
  if (!width) {
    return undefined;
  }
  const smaller = (copies ?? []).filter((copy) => copy.width < width);
  if (smaller.length === 0) {
    return undefined;
  }
  return [...smaller.sort((a, b) => a.width - b.width), { src, width }]
    .map((candidate) => `${candidate.src} ${candidate.width}w`)
    .join(', ');
}
