import { expect } from 'vitest';

/**
 * Texto hostil do banco para os unitários de escape do admin (invariante 5, #458): fecha
 * atributo entre aspas duplas e entre aspas simples, abre tag, fecha `<textarea>` e traz `&`.
 */
export const HOSTILE = `"'><img src=x onerror=alert(1)></textarea><script>&`;

/** `HOSTILE` escapado uma vez só. */
export const HOSTILE_ESCAPED =
  '&quot;&#39;&gt;&lt;img src=x onerror=alert(1)&gt;&lt;/textarea&gt;&lt;script&gt;&amp;';

/**
 * Nada do `HOSTILE` cru no markup (nem tag, nem as aspas que fecham atributo, nem `</textarea>`
 * a mais) e nada escapado duas vezes. Um apóstrofo legítimo do markup não reprova.
 */
export function expectNoRawHostile(html: string): void {
  expect(html).not.toContain('<img src=x');
  expect(html).not.toContain('<script');
  expect(html).not.toContain(`"'>`);
  expect(html).not.toContain("'><img");
  expect(html).not.toContain(`&quot;'`);
  expect(html).not.toMatch(/&amp;(?:amp|lt|gt|quot|#39);/);
  expect(html.match(/<\/textarea>/g)?.length ?? 0).toBe(html.match(/<textarea\b/g)?.length ?? 0);
}
