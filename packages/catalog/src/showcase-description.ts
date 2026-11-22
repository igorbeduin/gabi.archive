import type { ResolvedShowcaseCase } from './schemas';

/**
 * Tamanho máximo da descrição de SEO gerada, com o "…" (#385), em grafemas (o que se lê como um
 * caractere, #479), sobre o texto já em NFC. Vale também o teto em unidades UTF-16
 * (`SHOWCASE_SEO_DESCRIPTION_MAX_CODE_UNITS`): um texto com muitos acentos combinantes empilhados
 * cabe em 160 grafemas com milhares de unidades.
 */
export const SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH = 160;

/** Teto da descrição de SEO em unidades UTF-16, com o "…": o dobro do limite em grafemas (#479). */
export const SHOWCASE_SEO_DESCRIPTION_MAX_CODE_UNITS = 2 * SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH;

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

/**
 * Inicial de nome ou sigla com pontos ("J.", "J.K.", "E.U.A."): uma ou mais maiúsculas sozinhas,
 * cada uma seguida de ponto, contam como abreviação (#479). "J. K. Rowling desenhou…" não para em
 * "J.". Custo aceito: a frase que termina de fato numa palavra de uma letra maiúscula ("o plano B.",
 * "vitamina C.") emenda na seguinte; é raro, e o pior caso é uma descrição maior, ainda cortada em
 * ~160 caracteres.
 */
const INITIALS = /^(?:\p{Lu}\.)+$/u;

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
    // Palavra inteira até o ponto, sem pontuação de abertura: "(Sr." → "Sr.". Volta só até o
    // espaço anterior (#479): as palavras não se sobrepõem, então a linha é lida uma vez só, mesmo
    // com muitas abreviações seguidas ("A. A. A. …").
    let start = match.index;
    while (start > 0 && !/\s/u.test(firstLine[start - 1] ?? '')) {
      start -= 1;
    }
    const word = firstLine.slice(start, end).replace(/^["“‘'([]+/u, '');
    if (match[0] === '.' && (ABBREVIATIONS.has(word.toLowerCase()) || INITIALS.test(word))) {
      continue;
    }
    sentence = firstLine.slice(0, end);
    break;
  }
  return sentence.replace(/\s+/g, ' ').trim();
}

let segmenter: Intl.Segmenter | undefined;

/**
 * Grafemas do texto (o que se lê como um caractere): emoji com ZWJ, bandeira e letra com acento
 * combinante ficam inteiros (#479). `Intl.Segmenter` existe no Node da build e no workerd do site
 * (criado uma vez, na primeira descrição cortada); sem ele, cai no code point, que ao menos não parte
 * um par de surrogates.
 */
function graphemes(text: string): string[] {
  if (typeof Intl.Segmenter !== 'function') {
    return Array.from(text);
  }
  segmenter ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return Array.from(segmenter.segment(text), ({ segment }) => segment);
}

/**
 * Corta em `max` grafemas e `maxUnits` unidades UTF-16 (ambos com o "…") no fim de uma palavra; só
 * corta se passar de um dos dois. Conta e corta por grafema, para não partir um emoji, uma bandeira
 * ou um acento combinante ao meio.
 */
function truncateAtWord(text: string, max: number, maxUnits: number): string {
  // Nunca há mais grafemas que unidades UTF-16: abaixo do limite, nem segmenta.
  if (text.length <= max) {
    return text;
  }
  const chars = graphemes(text);
  if (chars.length <= max && text.length <= maxUnits) {
    return text;
  }
  // Grafemas inteiros que cabem antes do "…" nos dois limites.
  let taken = 0;
  let units = 0;
  while (
    taken < chars.length &&
    taken < max - 1 &&
    units + (chars[taken]?.length ?? 0) <= maxUnits - 1
  ) {
    units += chars[taken]?.length ?? 0;
    taken += 1;
  }
  const room = chars.slice(0, taken).join('');
  let cut = room;
  // O próximo caractere já é espaço: `room` termina numa palavra inteira.
  if (!/\s/u.test(chars[taken] ?? '')) {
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
    // Em NFC (#479): o acento em NFD vira uma unidade só, e a contagem bate com o que se vê.
    // NFC antes de achar a frase: uma inicial acentuada em NFD ("É.") também é inicial.
    const sentence = firstSentence(item.text.normalize('NFC'));
    if (sentence) {
      return truncateAtWord(
        sentence,
        SHOWCASE_SEO_DESCRIPTION_MAX_LENGTH,
        SHOWCASE_SEO_DESCRIPTION_MAX_CODE_UNITS
      );
    }
  }
  const description = caseData.description?.trim();
  if (!description || description.toLowerCase().includes(PLACEHOLDER_MARK)) {
    return undefined;
  }
  return description;
}
