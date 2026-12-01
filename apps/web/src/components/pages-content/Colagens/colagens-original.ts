/**
 * Cópia menor e original das peças do `/colagens` (#696). Nas bandejas a peça mostra a cópia que o
 * navegador escolheu (`<source data-copies>`). Ao ser agarrada, ou já solta na prancheta, passa ao
 * original, e o `<picture>` fica como o de uma peça sem cópias. O giro, o zoom e a exportação (#36)
 * são da prancheta, então só veem o original.
 */

const COPIES = 'source[data-copies]';

/** Trocas em andamento: agarrar e soltar a mesma peça não baixa o original duas vezes. */
const loading = new WeakSet<HTMLPictureElement>();

/** A peça ainda mostra uma cópia menor. */
export function showsCopy(img: HTMLImageElement): boolean {
  return img.closest('picture')?.querySelector(COPIES) != null;
}

/**
 * A URL do original, para a exportação. Enquanto a peça mostra a cópia, é o `src` do `<img>` (o
 * fallback, sempre o arquivo inteiro). Depois da troca, o que o navegador escolheu ao trocar: o
 * `currentSrc` só muda quando a imagem nova termina de carregar.
 */
export function originalSrc(img: HTMLImageElement): string {
  return showsCopy(img) ? img.src : img.dataset.original || img.currentSrc || img.src;
}

/**
 * Troca a cópia pelo original. Carrega e decodifica antes, num `<picture>` à parte com as mesmas
 * fontes, para a peça não piscar. Se falhar, a cópia fica, e a próxima vez tenta de novo. Devolve a
 * URL do original quando trocou.
 */
export async function showOriginal(piece: ParentNode): Promise<string | undefined> {
  const picture = piece.querySelector('picture');
  const copies = picture?.querySelector(COPIES);
  const img = picture?.querySelector('img');
  if (!picture || !copies || !img || loading.has(picture)) {
    return undefined;
  }
  loading.add(picture);
  const probe = document.createElement('picture');
  for (const source of picture.querySelectorAll(`source:not([data-copies])`)) {
    probe.append(source.cloneNode());
  }
  const original = document.createElement('img');
  probe.append(original);
  original.src = img.src;
  try {
    await original.decode();
  } catch {
    return undefined;
  } finally {
    loading.delete(picture);
  }
  img.dataset.original = original.currentSrc;
  copies.remove();
  return original.currentSrc;
}
