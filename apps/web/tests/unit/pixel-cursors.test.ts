import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

// Cursores pixelados (#544): os arquivos da issue, os tokens com o hotspot dentro da imagem e
// nenhum `grab`/`grabbing` nativo sozinho. O cursor que o navegador aplica em cada elemento está
// no `pixel-cursors.spec.ts`.

const webRoot = resolve(import.meta.dirname, '../..');
const imagesDir = join(webRoot, 'public/images');
const srcDir = join(webRoot, 'src');
const globalScss = readFileSync(join(srcDir, 'styles/global.scss'), 'utf8');

/** Tabela da issue: grade em células de 20 unidades, PNG a 1,6 px por célula, hotspot em px. */
const CURSORS = [
  { name: 'cursor-hand', token: '--cursor-gabi-hand', cells: [15, 20], png: [24, 32], hot: [9, 0] },
  {
    name: 'cursor-grab',
    token: '--cursor-gabi-grab',
    cells: [16, 21],
    png: [26, 34],
    hot: [13, 18],
  },
  {
    name: 'cursor-grabbing',
    token: '--cursor-gabi-grabbing',
    cells: [16, 14],
    png: [26, 22],
    hot: [13, 11],
  },
] as const;

/** Folhas, componentes e scripts do site: onde um `cursor` pode ser declarado. */
function styleSources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      return styleSources(path);
    }
    return /\.(scss|css|astro|ts)$/.test(entry) ? [path] : [];
  });
}

describe('cursores pixelados (#544)', () => {
  for (const { name, token, cells, png, hot } of CURSORS) {
    it(`${name}: PNG ${png.join('×')}, SVG na grade de ${cells.join('×')} células`, async () => {
      const meta = await sharp(join(imagesDir, `${name}.png`)).metadata();
      expect([meta.width, meta.height]).toEqual(png);

      const svg = readFileSync(join(imagesDir, `${name}.svg`), 'utf8');
      expect(svg).toContain(`viewBox="0 0 ${cells[0] * 20} ${cells[1] * 20}"`);
      expect(svg).toContain('shape-rendering="crispEdges"');
    });

    it(`${token}: PNG primeiro, SVG de reserva, o mesmo hotspot dentro da imagem`, () => {
      const [x, y] = hot;
      expect(globalScss).toContain(
        `${token}: url('/images/${name}.png') ${x} ${y}, url('/images/${name}.svg') ${x} ${y};`
      );
      expect(x).toBeLessThan(png[0]);
      expect(y).toBeLessThan(png[1]);
    });
  }

  it('a seta não muda', () => {
    expect(globalScss).toContain(
      "--cursor-gabi: url('/images/cursor.png') 2 0, url('/images/cursor.svg') 2 0;"
    );
    expect(globalScss).toMatch(
      /html \*:not\(input\):not\(textarea\):not\(select\) \{\s*cursor: var\(--cursor-gabi\), auto !important;/
    );
  });

  it('a mão vem depois da seta, com `pointer` de reserva, e cobre os descendentes', () => {
    const arrow = globalScss.indexOf('html *:not(input):not(textarea):not(select)');
    const hand = globalScss.indexOf('cursor: var(--cursor-gabi-hand), pointer !important;');
    expect(arrow).toBeGreaterThan(-1);
    expect(hand).toBeGreaterThan(arrow);
    expect(globalScss).toMatch(
      /html :is\(a\[href\], button, \[role='button'\], summary, label\[for\], \.archive-item\) \*/
    );
  });

  it('nenhum grab/grabbing nativo sem o desenho da Gabi na frente', () => {
    const bare: string[] = [];
    for (const file of styleSources(srcDir)) {
      const text = readFileSync(file, 'utf8');
      // Declaração em CSS (com ou sem o prefixo -webkit-) ou atribuição em script.
      const bareCursor = /cursor:\s*(-webkit-)?(grab|grabbing)\b|cursor\s*=\s*['"](grab|grabbing)/g;
      for (const match of text.matchAll(bareCursor)) {
        bare.push(`${file.slice(webRoot.length + 1)}: ${match[0]}`);
      }
    }
    expect(bare).toEqual([]);
  });
});
