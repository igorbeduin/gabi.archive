/**
 * Linhas da etiqueta rosa do Acervo (#356), como no Figma: `2026.` em cima e
 * `Zine Soft and Gentle.` embaixo, cada uma terminada em ponto.
 */

/** Linha do ano; string vazia quando o item não tem ano no banco (não inventa). */
export function archiveDateLine(date: string | undefined): string {
  const year = (date ?? '').trim().replace(/[.,]+$/, '');
  return year ? `${year}.` : '';
}

/** Linha do título, terminada em ponto (sem dobrar o ponto que já existe). */
export function archiveTitleLine(title: string): string {
  const text = title.trim();
  return text.endsWith('.') ? text : `${text}.`;
}
