import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { homeImageSizes } from '../../src/components/pages-content/Home/components/HomeSection/home-fit';

// Entrega dos estáticos de `public/` (#546): cache de `/images` e `/fonts`, imagens da Home no
// tamanho exibido e a imagem de compartilhamento leve. A regra que sai no `dist` (junto da de
// `/_astro/*`) e os cabeçalhos de verdade estão no `static-assets-delivery.spec.ts`.

const webRoot = resolve(import.meta.dirname, '../..');
const publicDir = join(webRoot, 'public');
const MODERATE_CACHE = 'public, max-age=86400, stale-while-revalidate=604800';

/** Regras de um `_headers` da Cloudflare: padrão → cabeçalhos (nome em minúsculas). */
function parseHeaders(text: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) {
      continue;
    }
    if (!/^\s/.test(line)) {
      current = new Map();
      rules.set(line.trim(), current);
      continue;
    }
    const [name, ...value] = line.trim().split(':');
    current?.set(name.trim().toLowerCase(), value.join(':').trim());
  }
  return rules;
}

/** O padrão do `_headers` (`*` casa qualquer coisa) vale para `path`? */
function matches(pattern: string, path: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(path);
}

describe('_headers de public/ (#546)', () => {
  const rules = parseHeaders(readFileSync(join(publicDir, '_headers'), 'utf8'));

  it('/images e /fonts com cache moderado, porque os nomes não têm hash', () => {
    expect(rules.get('/images/*')?.get('cache-control')).toBe(MODERATE_CACHE);
    expect(rules.get('/fonts/*')?.get('cache-control')).toBe(MODERATE_CACHE);
  });

  it('nenhuma regra dá Cache-Control a /_astro: o adapter só injeta o imutável sem ela', () => {
    // O `@astrojs/cloudflare` pula a regra `/_astro/*` se o `_headers` já tem Cache-Control para
    // ela, e a Cloudflare junta valores de regras diferentes com vírgula.
    for (const [pattern, headers] of rules) {
      if (matches(pattern, '/_astro/probe')) {
        expect(headers.has('cache-control'), pattern).toBe(false);
      }
    }
  });
});

/**
 * Arquivos com os `srcset` das imagens da lista da #546: os componentes da Home e, para a flor do
 * menu (fora da escala da Home), o `lib/nav-flower.ts`, que o `NavMenu.astro` usa desde a #708.
 */
const SRCSET_SOURCES = [
  'src/components/pages-content/Home/components/PearlWordmark/PearlWordmark.astro',
  'src/components/pages-content/Home/components/StarKeychain/StarKeychain.astro',
  'src/components/pages-content/Home/components/RightGifStar/RightGifStar.astro',
  // As estrelas dos rótulos DESIGNER e ARTISTA (#706).
  'src/components/pages-content/Home/components/GraphicDesigner/GraphicDesigner.astro',
  'src/components/pages-content/Home/components/MultimediaArtist/MultimediaArtist.astro',
  // A flor do menu (#708): o `srcset` fica em `lib/nav-flower.ts`; desde a #748 é uma imagem só.
  'src/lib/nav-flower.ts',
];

/**
 * Quantos `srcset` cada arquivo tem: um em todos. A flor do menu teve um por cor (#708) até a #748,
 * que a trocou por uma flor branca tingida pelo CSS.
 */
const SRCSETS: Record<string, number> = {};

/** Os candidatos `arquivo largura` dos `srcset` de um componente. */
function srcsetCandidates(source: string): { file: string; width: number }[] {
  return [...source.matchAll(/\/images\/([\w-]+\.\w+) (\d+)w/g)].map((m) => ({
    file: m[1],
    width: Number(m[2]),
  }));
}

describe('imagens da Home no tamanho exibido (#546)', () => {
  const sources = SRCSET_SOURCES.map((path) => ({
    path,
    text: readFileSync(join(webRoot, path), 'utf8'),
  }));

  it('cada imagem da lista tem srcset de 1x e 2x, só em WebP, e nenhum PNG', () => {
    for (const { path, text } of sources) {
      const candidates = srcsetCandidates(text);
      expect(candidates.length, path).toBe(2 * (SRCSETS[path] ?? 1));
      expect(
        candidates.every((c) => c.file.endsWith('.webp')),
        path
      ).toBe(true);
      expect(text, path).not.toMatch(/src(=|: )["']\/images\/[\w-]+\.png/);
    }
  });

  it('o NavMenu, que recebe os srcset da flor do nav-flower.ts, não aponta para nenhum PNG', () => {
    const navMenu = readFileSync(join(webRoot, 'src/components/ui/NavMenu/NavMenu.astro'), 'utf8');
    expect(navMenu).not.toMatch(/\/images\/[\w-]+\.png/);
  });

  it('cada candidato existe, é WebP com a largura do descritor e cabe no orçamento do Lighthouse', async () => {
    for (const { path, text } of sources) {
      for (const { file, width } of srcsetCandidates(text)) {
        const full = join(publicDir, 'images', file);
        const meta = await sharp(full).metadata();
        expect(meta.format, file).toBe('webp');
        expect(meta.width, `${path}: ${file}`).toBe(width);
        // O `image-delivery-insight` reprova o WebP com mais de 2/12 byte por pixel, se a
        // economia passa de 4 KiB (`ImageDelivery.js` do trace engine do Lighthouse 13).
        const pixels = width * (meta.height ?? 0);
        expect(statSync(full).size, file).toBeLessThanOrEqual(pixels / 6 + 4096);
      }
    }
  });

  it('o poster da flor também cabe no orçamento do Lighthouse', async () => {
    const full = join(publicDir, 'images/flores-poster-420.webp');
    const meta = await sharp(full).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 420, 525]);
    expect(statSync(full).size).toBeLessThanOrEqual((420 * 525) / 6 + 4096);
  });

  it('o sizes segue a escala da Home, com a mesma conta do retrato (#390)', () => {
    // Desde a #705 o maior estado é a abertura: a colagem (1920 × 866 de desenho) a 92% da tela no
    // eixo que limita, sem teto em px (na #769 era o quadro do Figma em escala até 1).
    expect(homeImageSizes(869.42)).toBe('min(41.7vw, 92.4vh)');
    expect(homeImageSizes(540)).toBe('min(25.9vw, 57.4vh)');
  });
});

describe('og-default.jpg (#546)', () => {
  it('JPEG de 1200 × 630 abaixo de 300 KB', async () => {
    const full = join(publicDir, 'images/og-default.jpg');
    const meta = await sharp(full).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1200, 630]);
    expect(statSync(full).size).toBeLessThan(300 * 1024);
  });
});
