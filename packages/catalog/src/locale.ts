import { z } from 'zod';

/**
 * Bilingual fields of the database (ADR 013). A translatable value is either
 * the legacy plain value — Portuguese only, which is every document written
 * before #71 — or `{ pt, en? }`. A missing or empty `en` falls back to `pt`.
 */

export const LOCALES = ['pt', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'pt';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** `Astro.currentLocale`, a cookie, a URL segment… → a supported locale, `pt` otherwise. */
export function toLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

export type LocalizedObject<T> = { pt: T; en?: T };
export type Localized<T> = T | LocalizedObject<T>;

/**
 * Only for leaf values that are never objects (strings, string arrays): an
 * object value would be ambiguous with `{ pt, en }`. `en` takes its own schema
 * so a required `pt` (`min(1)`) still accepts an empty `en`, which reads as `pt`.
 */
export function localized<T extends z.ZodType<string | string[]>, E extends z.ZodType = T>(
  schema: T,
  en: E = schema as unknown as E
) {
  return z.union([schema, z.object({ pt: schema, en: en.optional() }).strict()]);
}

export const LocalizedTextSchema = localized(z.string());
export const LocalizedLinesSchema = localized(z.array(z.string()));
export type LocalizedText = z.infer<typeof LocalizedTextSchema>;
export type LocalizedLines = z.infer<typeof LocalizedLinesSchema>;

export function isLocalizedObject<T>(value: Localized<T>): value is LocalizedObject<T> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    'pt' in value &&
    (typeof value.pt === 'string' || Array.isArray(value.pt)) &&
    Object.keys(value).every((key) => key === 'pt' || key === 'en')
  );
}

function isBlank(value: unknown): boolean {
  return value == null || value === '' || (Array.isArray(value) && value.length === 0);
}

/** The value in `locale`; `en` falls back to `pt` when absent or empty. */
export function localize<T>(value: Localized<T>, locale: Locale): T {
  if (!isLocalizedObject(value)) {
    return value;
  }
  if (locale === 'en' && !isBlank(value.en)) {
    return value.en as T;
  }
  return value.pt;
}

/**
 * Whether `localize(value, locale)` shows Portuguese on a page in another locale (#758): `en`
 * absent or empty, or a plain value, which ADR 013 reads as Portuguese only. The content does not
 * change; the page only marks that text with `lang="pt-BR"`, so hyphenation and screen readers
 * follow Portuguese (WCAG 3.1.2). An empty value shows nothing and is never a fallback.
 */
export function isLocaleFallback(
  value: Localized<unknown> | null | undefined,
  locale: Locale
): boolean {
  if (locale === DEFAULT_LOCALE || isBlank(value)) {
    return false;
  }
  if (isLocalizedObject(value as Localized<unknown>)) {
    const { pt, en } = value as LocalizedObject<unknown>;
    return isBlank(en) && !isBlank(pt);
  }
  return typeof value === 'string' || Array.isArray(value);
}

/**
 * Writes one locale and keeps the other. A plain value stays plain while only
 * `pt` is edited, so documents nobody translated keep their current shape.
 */
export function setLocalized<T>(value: Localized<T>, locale: Locale, next: T): Localized<T> {
  const current: LocalizedObject<T> = isLocalizedObject(value) ? value : { pt: value };
  if (locale === 'pt') {
    return isLocalizedObject(value) ? { ...current, pt: next } : next;
  }
  if (isBlank(next)) {
    const { en: _drop, ...rest } = current;
    return isLocalizedObject(value) ? rest : value;
  }
  return { ...current, en: next };
}

/** `value` as `{ pt, en? }`. What the migration writes and the admin (#72) edits. */
export function toLocalizedObject<T>(value: Localized<T>): LocalizedObject<T> {
  return isLocalizedObject(value) ? value : { pt: value };
}

/** `T` with every `Localized<X>` collapsed to `X`: a document as one locale reads it. */
export type Resolved<T> =
  T extends LocalizedObject<infer U>
    ? U
    : T extends string | number | boolean | null | undefined
      ? T
      : T extends readonly (infer E)[]
        ? Resolved<E>[]
        : { [K in keyof T]: Resolved<T[K]> };

/**
 * A whole document in one locale: every `{ pt, en? }` inside it becomes the
 * value for `locale`. Pages and `SeoHead` read through here, so they keep
 * working with plain strings.
 */
export function localizeDocument<T>(document: T, locale: Locale): Resolved<T> {
  return mapLocalized(document, (value) => localize(value, locale)) as Resolved<T>;
}

/**
 * The fields of `document` that `localizeDocument(document, locale)` shows in Portuguese on a page
 * in another locale (#758), as dotted paths with the real index or key in place of each `*` of
 * `paths` (`media.3.text`, `about.clients.0`). Empty in `pt`. A plain value cannot be told apart
 * from any other string by its shape, so this needs the map of the translatable fields.
 */
export function localeFallbacks(
  document: unknown,
  locale: Locale,
  paths: LocalizedPaths
): ReadonlySet<string> {
  const found = new Set<string>();
  if (locale === DEFAULT_LOCALE) {
    return found;
  }
  const visit = (node: unknown, segments: string[], at: string[]) => {
    if (node == null) {
      return;
    }
    const [head, ...rest] = segments;
    if (head === undefined) {
      if (isLocaleFallback(node as Localized<unknown>, locale)) {
        found.add(at.join('.'));
      }
      return;
    }
    for (const [key, child] of pathChildren(node, head)) {
      visit(child, rest, [...at, key]);
    }
  };
  for (const path of paths) {
    visit(document, path.split('.'), []);
  }
  return found;
}

/**
 * The children of `node` that the path segment `head` walks, as `[key, child]`: every element or
 * value for `*`, the one at `head` otherwise (none on a leaf or when it is absent).
 */
function pathChildren(node: unknown, head: string): [string, unknown][] {
  if (typeof node !== 'object' || node === null) {
    return [];
  }
  if (head === '*') {
    return Object.entries(node);
  }
  if (Array.isArray(node) || !(head in node)) {
    return [];
  }
  return [[head, (node as Record<string, unknown>)[head]]];
}

/**
 * Every translatable field at `paths` turned into `{ pt, en? }`; `converted`
 * counts the plain values that changed shape. Fields already bilingual, and
 * absent optional ones, stay as they are.
 */
export function normalizeLocalized<T>(
  document: T,
  paths: LocalizedPaths
): { document: T; converted: number } {
  let converted = 0;
  const toObject = (value: unknown) => {
    if (isLocalizedObject(value as Localized<unknown>)) {
      return value;
    }
    converted += 1;
    return { pt: value };
  };
  let result: unknown = document;
  for (const path of paths) {
    result = mapPath(result, path.split('.'), toObject);
  }
  return { document: result as T, converted };
}

function mapLocalized(node: unknown, fn: (value: Localized<unknown>) => unknown): unknown {
  if (Array.isArray(node)) {
    return node.map((child) => mapLocalized(child, fn));
  }
  if (typeof node !== 'object' || node === null) {
    return node;
  }
  if (isLocalizedObject(node as Localized<unknown>)) {
    return fn(node as Localized<unknown>);
  }
  return Object.fromEntries(
    Object.entries(node).map(([key, child]) => [key, mapLocalized(child, fn)])
  );
}

/**
 * Where the translatable fields of a document are, as dotted paths. `*` walks
 * every element of an array or every value of a record. A plain value cannot
 * be told apart from any other string by its shape, so normalising needs the
 * map; reading does not (see `localizeDocument`).
 */
export type LocalizedPaths = readonly string[];

function mapPath(node: unknown, segments: string[], leaf: (value: unknown) => unknown): unknown {
  if (node == null) {
    return node;
  }
  const [head, ...rest] = segments;
  if (head === undefined) {
    return leaf(node);
  }
  if (head === '*') {
    if (Array.isArray(node)) {
      return node.map((child) => mapPath(child, rest, leaf));
    }
    if (typeof node === 'object') {
      return Object.fromEntries(
        Object.entries(node).map(([key, child]) => [key, mapPath(child, rest, leaf)])
      );
    }
    return node;
  }
  if (typeof node !== 'object' || Array.isArray(node) || !(head in node)) {
    return node;
  }
  const record = node as Record<string, unknown>;
  return { ...record, [head]: mapPath(record[head], rest, leaf) };
}
