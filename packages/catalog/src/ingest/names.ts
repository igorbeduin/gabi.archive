/**
 * Naming rules of the ingest (ADR 010). The designer names folders and files
 * the way she likes; these functions derive stable ids, slugs and titles.
 */

export function slugify(value: string): string {
  const slug = value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)
    .replace(/-+$/g, '');
  return slug || 'item';
}

/**
 * Splits a leading manual ordering prefix: `01-langart`, `02_a leste`,
 * `03. Djs`, `4 - Foo` all mean "put me in this position".
 */
export function stripOrderPrefix(name: string): { order: number | null; rest: string } {
  const match =
    name.match(/^\s*(\d{1,3})\s*[-_.)]?\s+?(.*)$/) || name.match(/^\s*(\d{1,3})[-_.]\s*(.*)$/);
  if (!match?.[2]?.trim()) {
    return { order: null, rest: name.trim() };
  }
  return { order: Number(match[1]), rest: match[2].trim() };
}

const SMALL_WORDS = new Set(['a', 'as', 'e', 'da', 'das', 'de', 'do', 'dos', 'em', 'o', 'os']);

/**
 * Turns a folder or file name into a display title. Names that already look
 * written ("Leticila Piercer") are only cleaned up; machine-ish names
 * ("langart_studio") get title-cased.
 */
export function prettifyName(name: string): string {
  const cleaned = name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return '';
  }
  if (/[A-ZÀ-Þ]/.test(cleaned)) {
    return cleaned;
  }
  return cleaned
    .split(' ')
    .map((word, index) =>
      index > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)
    )
    .join(' ');
}

/** Appends `-2`, `-3`… until the value is free, and reserves it. */
export function uniqueKey(base: string, taken: Set<string>): string {
  const seed = base || 'item';
  if (!taken.has(seed)) {
    taken.add(seed);
    return seed;
  }
  let suffix = 2;
  while (taken.has(`${seed}-${suffix}`)) {
    suffix += 1;
  }
  const next = `${seed}-${suffix}`;
  taken.add(next);
  return next;
}

/** Sorts like a file manager: `img2` before `img10`. */
export function compareNatural(a: string, b: string): number {
  return a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });
}

// Only plausible years, or `IMG_0099` would read as a 0099 photograph.
const YEAR = '(?:1[89]|20)\\d{2}';

const YEAR_PATTERNS: RegExp[] = [
  new RegExp(`^(?<title>.*?)[\\s,;_-]*\\((?<date>${YEAR})\\)\\s*$`),
  new RegExp(`^(?<title>.*?)\\s*[,—–-]\\s*(?<date>${YEAR})\\s*$`),
  new RegExp(`^(?<title>.*?)[\\s_]+(?<date>${YEAR})\\s*$`),
];

/**
 * Reads "title + year" out of a file name: `Zine Soft and Gentle, 2026`,
 * `Cavalo — 2024`, `serpente_2019`.
 */
export function parseTitleAndDate(fileName: string): { title: string; date: string } {
  const base = fileName.replace(/\.[a-z0-9]+$/i, '').trim();
  for (const pattern of YEAR_PATTERNS) {
    const match = base.match(pattern);
    const title = match?.groups?.title?.trim();
    const date = match?.groups?.date;
    if (title && date) {
      return { title: prettifyName(title), date };
    }
  }
  return { title: prettifyName(base), date: '' };
}

/** True when a name carries no editorial meaning (`IMG_2043`, `01`, `DSC0001`). */
export function isOpaqueName(name: string): boolean {
  const base = name.replace(/\.[a-z0-9]+$/i, '').trim();
  if (!base) {
    return true;
  }
  return /^(img|dsc|dscn|foto|photo|image|scan|captura|screenshot)?[\s_-]*\d+$/i.test(base);
}
