/**
 * JSON para um `<script type="application/ld+json">` com `set:html` (#183).
 *
 * `JSON.stringify` não escapa `<`: um título do banco com `</script>` fecharia o bloco e o resto
 * viraria HTML (XSS no site público). Escapar `<`, `>` e `&` como `\uXXXX` mantém o JSON válido e
 * idêntico depois do `JSON.parse`; U+2028 e U+2029 também, por compatibilidade com parsers de JS.
 * Os dois separadores são montados por código: escritos literais, viram quebra de linha no fonte.
 */
const LINE_SEPARATOR = String.fromCharCode(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCharCode(0x2029);
const UNSAFE = new RegExp(`[<>&${LINE_SEPARATOR}${PARAGRAPH_SEPARATOR}]`, 'g');

const toUnicodeEscape = (ch: string) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;

export function jsonLdSafe(value: object): string {
  return JSON.stringify(value).replace(UNSAFE, toUnicodeEscape);
}
