import { z } from 'zod';

/**
 * Schemas zod dos campos bilíngues (ADR 013). Fora de `locale.ts` para o cliente ler os idiomas
 * sem levar o zod (#561).
 */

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
