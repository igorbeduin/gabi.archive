import type { ResolvedShowcaseCase } from './schemas';

/** Tamanho máximo da descrição de SEO gerada, com o "…" (#385). */
export const SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH = 160;

/** Marca do texto provisório que o ingest gravou na `description` dos cases antigos. */
const PLACEHOLDER_MARK = 'conteúdo editorial pendente';

/**
 * Abreviações que terminam em ponto sem terminar a frase (PT e EN), comparadas em minúsculas com
 * a palavra inteira antes do ponto: "Sr. Fulano criou…" não para em "Sr.".
 */
const ABBREVIATIONS = new Set([
  'sr.',
  'sra.',
  'srta.',
  'dr.',
  'dra.',
  'prof.',
  'profa.',
  'mr.',
  'mrs.',
  'ms.',
  'st.',
  'etc.',
  'p.',
  'ex.',
  'e.g.',
  'i.e.',
]);

/** Fim de frase: `.`, `!`, `?` ou `…`, talvez com aspas ou parênteses de fechamento, e espaço ou fim. */
const SENTENCE_END = /[.!?…]["”’')\]]*(?=\s|$)/gu;

/**
 * Primeira frase: até o primeiro fim de frase que não é abreviação, sem passar da primeira quebra
 * de linha (um bloco como a ficha técnica não tem ponto final).
 */
function firstSentence(text: string): string {
  const firstLine = text.trim().split(/\n/)[0] ?? '';
  let sentence = firstLine;
  for (const match of firstLine.matchAll(SENTENCE_END)) {
    const end = match.index + match[0].length;
    // Palavra inteira até o ponto, sem pontuação de abertura: "(Sr." → "sr.".
    const word = (firstLine.slice(0, end).split(/\s/).at(-1) ?? '')
      .replace(/^["“‘'([]+/u, '')
      .toLowerCase();
    if (match[0] === '.' && ABBREVIATIONS.has(word)) {
      continue;
    }
    sentence = firstLine.slice(0, end);
    break;
  }
  return sentence.replace(/\s+/g, ' ').trim();
}

/**
 * Corta em `max` caracteres (com o "…") no fim de uma palavra; só corta se passar de `max`. Conta
 * e corta por code point, para não partir um emoji (par de surrogates) ao meio.
 */
function truncateAtWord(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) {
    return text;
  }
  const room = chars.slice(0, max - 1).join('');
  let cut = room;
  // O próximo caractere já é espaço: `room` termina numa palavra inteira.
  if (!/\s/u.test(chars[max - 1] ?? '')) {
    const lastSpace = room.lastIndexOf(' ');
    // Uma palavra só, maior que o limite: não há onde cortar entre palavras.
    cut = lastSpace > 0 ? room.slice(0, lastSpace) : room;
  }
  return `${cut.replace(/[\s,;:.!?…–—-]+$/u, '')}…`;
}

/**
 * Descrição de SEO de um case já localizado (`localizeDocument`), decisão do dono de 12/11/2026
 * (#385): não há campo no admin, ela é gerada.
 * 1. Com bloco de texto: a primeira frase do primeiro bloco com texto, cortada em ~160 caracteres
 *    no fim de uma palavra, com "…" se cortou.
 * 2. Senão, a `description` do case, a menos que seja o texto provisório ("conteúdo editorial
 *    pendente"), que conta como vazia.
 * 3. Senão, `undefined`: o `SeoHead` cai na descrição padrão do site.
 */
export function showcaseSeoDescription(
  caseData: Pick<ResolvedShowcaseCase, 'description' | 'media'>
): string | undefined {
  for (const item of caseData.media) {
    if (item.type !== 'text') {
      continue;
    }
    const sentence = firstSentence(item.text);
    if (sentence) {
      return truncateAtWord(sentence, SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH);
    }
  }
  const description = caseData.description?.trim();
  if (!description || description.toLowerCase().includes(PLACEHOLDER_MARK)) {
    return undefined;
  }
  return description;
}
