import { existsSync, readFileSync, statSync } from 'node:fs';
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

  it('o sizes segue a escala da Home, com a mesma conta do retrato (#390) e o palco retrato mobile (#894)', () => {
    // Desde a #705 o maior estado é a abertura: a colagem (1920 × 866 no desktop; 1080 × 1160 no
    // celular retrato, #894) a 92% da tela no eixo que limita, sem teto em px.
    expect(homeImageSizes(869.42)).toBe(
      '(max-width: 768px) and (orientation: portrait) min(74.1vw, 69vh), min(41.7vw, 92.4vh)'
    );
    expect(homeImageSizes(540)).toBe(
      '(max-width: 768px) and (orientation: portrait) min(46vw, 42.9vh), min(25.9vw, 57.4vh)'
    );
  });
});

/**
 * Marcadores de metadados de um JPEG, do SOI até o SOS (#555): APP1–APP15 (`FFE1`–`FFEF`: EXIF,
 * XMP, ICC, IPTC/Photoshop, Adobe…) e COM (`FFFE`). O APP0 (JFIF) é aceito: só leva a versão, a
 * densidade em pixels e uma miniatura opcional, nada de câmera, autoria ou lugar, e muitos
 * codificadores sempre o escrevem.
 */
function metadataMarkers(bytes: Buffer): string[] {
  const found: string[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1];
    if (marker === 0xda) {
      break;
    }
    if (marker >= 0xe1 && marker <= 0xef) {
      found.push(`APP${marker - 0xe0}`);
    } else if (marker === 0xfe) {
      found.push('COM');
    }
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return found;
}

describe('imagem de compartilhamento da Home (#555, #860)', () => {
  // A captura real da Home em 1200 × 630, com nome novo a cada troca: o cache de `/images` é de um
  // dia, e os apps de mensagem guardam a prévia por mais tempo. A #860 recapturou a Home depois da
  // abertura centrada (#844). A captura anterior (#555) saiu na #885, depois
  // que o `site.json` do R2 passou a apontar para o novo (#881). O `og-default.jpg` saiu na #790.
  const OG_IMAGE = '/images/og-home-2026-12-15.jpg';
  const full = join(publicDir, OG_IMAGE);

  it('é o ogImage do site.json do fixture', () => {
    const site = JSON.parse(
      readFileSync(resolve(webRoot, '../../packages/catalog/db/site.json'), 'utf8')
    ) as { site: { ogImage: string } };
    expect(site.site.ogImage).toBe(OG_IMAGE);
  });

  it('é JPEG de verdade (não PNG renomeado), 1200 × 630, abaixo de 300 KB e sem metadados', async () => {
    const bytes = readFileSync(full);
    expect([...bytes.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    const meta = await sharp(full).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 1200, 630]);
    expect([meta.exif, meta.xmp, meta.iptc, meta.icc, meta.comments]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(metadataMarkers(bytes)).toEqual([]);
    expect(statSync(full).size).toBeLessThan(300 * 1024);
  });

  it('a varredura dos marcadores reprova JPEG com EXIF ou comentário', async () => {
    const plain = await sharp({
      create: { width: 8, height: 8, channels: 3, background: '#f2f2f2' },
    })
      .jpeg()
      .toBuffer();
    expect(metadataMarkers(plain)).toEqual([]);
    const withExif = await sharp(plain)
      .withExif({ IFD0: { Copyright: 'teste' } })
      .jpeg()
      .toBuffer();
    expect(metadataMarkers(withExif)).toContain('APP1');
    // COM logo depois do SOI: FF FE, tamanho (2 bytes, contando a si mesmo) e o texto.
    const text = Buffer.from('comentario');
    const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0, text.length + 2]), text]);
    const withComment = Buffer.concat([plain.subarray(0, 2), com, plain.subarray(2)]);
    expect(metadataMarkers(withComment)).toEqual(['COM']);
  });
});

describe('og-home-2026-12.jpg (#885)', () => {
  it('a captura anterior da Home saiu de public/', () => {
    expect(existsSync(join(publicDir, 'images/og-home-2026-12.jpg'))).toBe(false);
  });
});

describe('og-default.jpg (#790)', () => {
  it('a imagem de compartilhamento antiga saiu de public/', () => {
    expect(existsSync(join(publicDir, 'images/og-default.jpg'))).toBe(false);
  });
});
