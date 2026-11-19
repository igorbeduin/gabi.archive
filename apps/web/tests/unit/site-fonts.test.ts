import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Fonte do site (#351): Archivo Narrow auto-hospedada, sem Aptos sobrando no site.

const webRoot = resolve(import.meta.dirname, '../..');
const fontsDir = join(webRoot, 'public/fonts');
const stylesDir = resolve(webRoot, '../../packages/styles');
const typography = readFileSync(join(stylesDir, '_typography.scss'), 'utf8');
// O `@font-face` da PF Pixel Script fica nos tokens compartilhados com o admin.
const typeTokens = readFileSync(join(stylesDir, '_type-tokens.scss'), 'utf8');
const layout = readFileSync(join(webRoot, 'src/layouts/Layout.astro'), 'utf8');
const globalStyles = readFileSync(join(webRoot, 'src/styles/global.scss'), 'utf8');
const dynamicTitleStyles = readFileSync(
  join(webRoot, 'src/components/ui/DynamicTitle/DynamicTitle.styles.scss'),
  'utf8'
);

/** Os `url('/fonts/…')` de um texto, sem o prefixo. */
function fontUrls(text: string): string[] {
  return [...text.matchAll(/\/fonts\/([\w.-]+)/g)].map((m) => m[1]);
}

describe('fontes do site', () => {
  it('corpo e títulos usam a Archivo Narrow com -0,05em', () => {
    expect(typography).toMatch(/^\$font-body: 'Archivo Narrow',/m);
    expect(typography).toMatch(/^\$font-display: \$font-body;/m);
    expect(typography).toMatch(/^\$letter-spacing-body: -0\.05em;/m);
  });

  it('o -0,05em é declarado em cada elemento, não herdado em px de um ancestral', () => {
    // `em` em letter-spacing vira px no elemento que o declara: só no `body` (16px), um texto de
    // 28px herdaria -0,8px em vez do -1,4px do Figma.
    expect(globalStyles).toMatch(
      /^:where\(body \*\) \{\n\s+letter-spacing: \$letter-spacing-body;/m
    );
    // No DynamicTitle o tamanho está nos spans: a raiz não declara o espaçamento.
    const root = dynamicTitleStyles.slice(
      dynamicTitleStyles.indexOf('.dynamic-title {'),
      dynamicTitleStyles.indexOf('&__pixel')
    );
    expect(root).not.toMatch(/^\s*letter-spacing:/m);
    expect(dynamicTitleStyles).toMatch(
      /&__pixel,\n\s+&__display \{\n\s+letter-spacing: var\(--letter-spacing, #\{\$letter-spacing-body\}\);/
    );
  });

  it('cada arquivo citado no @font-face e no preload existe em public/fonts', () => {
    const cited = [...fontUrls(typography), ...fontUrls(typeTokens), ...fontUrls(layout)];
    expect(cited).toContain('archivo-narrow-latin-wght-normal.woff2');
    for (const file of cited) {
      expect(existsSync(join(fontsDir, file)), file).toBe(true);
    }
  });

  it('nenhum arquivo nem @font-face da Aptos sobra no site', () => {
    expect(readdirSync(fontsDir).filter((file) => /aptos/i.test(file))).toEqual([]);
    expect(typography).not.toMatch(/aptos/i);
    expect(layout).not.toMatch(/aptos/i);
  });

  it('a licença da Archivo Narrow acompanha os arquivos', () => {
    expect(readFileSync(join(fontsDir, 'archivo-narrow-OFL.txt'), 'utf8')).toContain(
      'SIL Open Font License'
    );
  });

  it('os arquivos da Archivo Narrow são os do @fontsource-variable/archivo-narrow 5.3.0', () => {
    // Procedência (#457): o pacote saiu das dependências e o conteúdo fica fixado aqui; uma troca
    // silenciosa do asset público reprova. Os sha256 são os de `files/` e do `LICENSE` do pacote.
    const sha256 = (file: string) =>
      createHash('sha256')
        .update(readFileSync(join(fontsDir, file)))
        .digest('hex');
    expect(sha256('archivo-narrow-latin-wght-normal.woff2')).toBe(
      'e1097881272dd16039ffb9f8b5108332926750842d1fea1dd059d5396bb83ef2'
    );
    expect(sha256('archivo-narrow-latin-ext-wght-normal.woff2')).toBe(
      '2eaf4bd71b5467c7423838b3e255c3736f6af0203bb81c0ff4b655608a59c209'
    );
    expect(sha256('archivo-narrow-OFL.txt')).toBe(
      'd75534d749c6421b070453af6a3fcbfbcb4bb2b9186392dfbe5a567535e806d5'
    );
  });

  it('o @font-face da Archivo Narrow usa format(woff2), não a sintaxe antiga', () => {
    const faces = [...typography.matchAll(/src: url\('\/fonts\/archivo-narrow-[^)]+\) (\S+);/g)];
    expect(faces.map((m) => m[1])).toEqual(["format('woff2')", "format('woff2')"]);
  });

  it('todo arquivo de public/fonts é citado (nenhuma fonte sem uso)', () => {
    const cited = new Set([...fontUrls(typography), ...fontUrls(typeTokens), ...fontUrls(layout)]);
    const files = readdirSync(fontsDir).filter((file) => file.endsWith('.woff2'));
    expect(files.filter((file) => !cited.has(file))).toEqual([]);
  });
});
