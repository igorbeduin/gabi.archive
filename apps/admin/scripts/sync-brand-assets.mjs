#!/usr/bin/env node
/**
 * Monta o `public/` do admin para o deploy do Pages ficar autocontido. Tema "Colagem" (#541): o
 * admin usa as fontes do site (Archivo Narrow, #351, e PF Pixel Script), o logo "Gabi" de pérolas e
 * a estrela do item ativo do menu, todos copiados de `apps/web/public/`, mais o favicon do site.
 * `fonts/` e `images/` são refeitas a cada sync, para nada antigo (como a Aptos, que saiu) ir junto.
 */
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_PUBLIC = path.resolve(ROOT, '../web/public');
const DEST = path.join(ROOT, 'public');

const ASSETS = {
  fonts: [
    'archivo-narrow-latin-wght-normal.woff2',
    'archivo-narrow-latin-ext-wght-normal.woff2',
    // A licença (SIL OFL) segue a fonte, como no site.
    'archivo-narrow-OFL.txt',
    'pfpixelscript.woff2',
  ],
  images: ['gabi-perolas-336.webp', 'estrela.png'],
};

for (const [dir, files] of Object.entries(ASSETS)) {
  rmSync(path.join(DEST, dir), { recursive: true, force: true });
  mkdirSync(path.join(DEST, dir), { recursive: true });
  for (const file of files) {
    cpSync(path.join(WEB_PUBLIC, dir, file), path.join(DEST, dir, file));
  }
}
for (const file of ['favicon.svg', 'favicon.ico', 'favicon-32x32.png']) {
  cpSync(path.join(WEB_PUBLIC, file), path.join(DEST, file));
}
console.log('sync-brand-assets: fontes, imagens da marca e favicon do site copiados');
