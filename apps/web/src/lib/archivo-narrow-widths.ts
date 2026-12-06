/**
 * GERADO por `scripts/fonts/archivo-narrow-widths.mjs` (`npm run fonts:widths`); não edite à mão.
 *
 * Avanço de cada glifo da Archivo Narrow no peso 400 (o da `/contato`), em milésimos de `em`, sem o
 * espaçamento entre letras (#745), lido das fontes que o site serve, a do latim primeiro, em
 * `apps/web/public/fonts/`: ASCII, Latin-1, Latin Extended-A e a pontuação tipográfica comum. Batem
 * com a largura medida no Chromium. Fontes de origem (`archivo-narrow-widths.test.ts` confere):
 * - `archivo-narrow-latin-wght-normal.woff2`: sha256 e1097881272dd16039ffb9f8b5108332926750842d1fea1dd059d5396bb83ef2
 * - `archivo-narrow-latin-ext-wght-normal.woff2`: sha256 2eaf4bd71b5467c7423838b3e255c3736f6af0203bb81c0ff4b655608a59c209
 */
const GROUPS: [number, string][] = [
  [0, '`¨´¸'],
  [157, "'"],
  [182, 'jlĵĺļľŀłſ‘’‚'],
  [213, '|¦'],
  [228, ' !,./:;I[\\]fit·ÌÍÎÏìíîïĨĩĪīĬĭĮįİıţť'],
  [229, 'ŧ'],
  [273, '()-r¡²³¹ŕŗř“”„'],
  [274, '{}'],
  [287, '•'],
  [291, '"'],
  [299, 'º'],
  [303, 'ª'],
  [319, '*'],
  [385, '^'],
  [400, '°'],
  [408, 'ĸ'],
  [410, 'Jcksvxyz¯çýÿćĉċčĳĴķśŝşšŷźżž'],
  [440, '¶'],
  [
    456,
    '#$0123456789?L_abdeghnopqu¢£¤¥§«µ»àáâãäåèéêëðñòóôõöøùúûüþāăąďđēĕėęěĝğġģĥħĹĻĽĿŁńņňŉŋōŏőũūŭůűų–€',
  ],
  [479, '+<=>~¬×'],
  [501, 'FTZ¿ßŢŤŦŹŻŽ'],
  [547, '&ABEKPSVXYÀÁÂÃÄÅÈÉÊËÝÞĀĂĄĒĔĖĘĚĶŚŜŞŠŶŸ'],
  [549, '±÷'],
  [592, 'CDHNRUwÇÐÑÙÚÛÜĆĈĊČĎĐĤĦŃŅŇŊŔŖŘŨŪŬŮŰŲŵ'],
  [604, '©®'],
  [638, 'GOQÒÓÔÕÖØĜĞĠĢĲŌŎŐ'],
  [683, 'Mm¼½¾'],
  [729, '%æ'],
  [774, 'WœŴ'],
  [820, 'ÆŒ—…™'],
  [832, '@'],
];

/** Caractere fora da tabela (outra escrita): 1 em, mais largo que todo glifo dela. */
const UNKNOWN_WIDTH = 1;
/** Emoji (desenhado pela fonte de emoji do sistema, mais largo que uma letra). */
const PICTOGRAPHIC_WIDTH = 1.3;
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;
/** Junção e seletores de variação dos emoji: não desenham nada sozinhos. */
const INVISIBLE = /[\u200D\uFE0E\uFE0F]/u;

const WIDTHS = new Map<string, number>(
  GROUPS.flatMap(([width, chars]) => [...chars].map((char) => [char, width / 1000] as const))
);

/** Avanço do glifo de `char` na Archivo Narrow, em `em`. */
export function glyphWidth(char: string): number {
  const width = WIDTHS.get(char);
  if (width !== undefined) {
    return width;
  }
  if (INVISIBLE.test(char)) {
    return 0;
  }
  return PICTOGRAPHIC.test(char) ? PICTOGRAPHIC_WIDTH : UNKNOWN_WIDTH;
}
