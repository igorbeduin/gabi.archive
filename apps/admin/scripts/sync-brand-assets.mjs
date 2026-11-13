#!/usr/bin/env node
/**
 * Monta o `public/` do admin para o deploy do Pages ficar autocontido: as fontes
 * do admin (Aptos, em `apps/admin/fonts/`), a PF Pixel Script e o favicon do site.
 * O site trocou a Aptos pela Archivo Narrow (#351); o admin continua na Aptos.
 */
import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_PUBLIC = path.resolve(ROOT, '../web/public');
const DEST = path.join(ROOT, 'public');

mkdirSync(path.join(DEST, 'fonts'), { recursive: true });
cpSync(path.join(ROOT, 'fonts'), path.join(DEST, 'fonts'), { recursive: true });
cpSync(
  path.join(WEB_PUBLIC, 'fonts', 'pfpixelscript.woff2'),
  path.join(DEST, 'fonts', 'pfpixelscript.woff2')
);
for (const file of ['favicon.svg', 'favicon.ico', 'favicon-32x32.png']) {
  cpSync(path.join(WEB_PUBLIC, file), path.join(DEST, file));
}
console.log('sync-brand-assets: fontes do admin + favicon copiados');
