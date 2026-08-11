#!/usr/bin/env node
/**
 * Parse + invariantes dos catálogos de mídia (Milestone 9).
 * Uso: npm run catalogs:check
 */
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArchiveManifest, parseDirectoryManifest } from '../src/lib/storage/schemas.ts';

const root = path.join(fileURLToPath(new URL('..', import.meta.url)));
const catalogsDir = path.join(root, 'src/data/catalogs');
const showcaseDir = path.join(root, 'src/content/showcase');
const imagesDir = path.join(root, 'public/images');

async function exists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function loadJson(fileName) {
  const raw = await readFile(path.join(catalogsDir, fileName), 'utf8');
  return JSON.parse(raw);
}

const warnings = [];

const archive = parseArchiveManifest(await loadJson('archive.manifest.json'));
for (const id of archive.order) {
  const item = archive.items[id];
  const keyPath = path.join(imagesDir, item.key);
  const withExt = item.ext ? `${keyPath}.${item.ext}` : null;
  const ok =
    (await exists(keyPath)) ||
    (withExt ? await exists(withExt) : false) ||
    (await exists(`${keyPath}.jpg`)) ||
    (await exists(`${keyPath}.webp`)) ||
    (await exists(`${keyPath}.avif`)) ||
    (await exists(`${keyPath}.png`));
  if (!ok) {
    warnings.push(`archive: missing public file for key "${item.key}" (id ${id})`);
  }
}

for (const name of ['branding', 'trabalhos']) {
  const manifest = parseDirectoryManifest(await loadJson(`${name}.manifest.json`));
  for (const id of manifest.order) {
    const item = manifest.items[id];
    const showcasePath = path.join(showcaseDir, `${item.slug}.json`);
    if (!(await exists(showcasePath))) {
      warnings.push(`directory/${name}: slug "${item.slug}" has no showcase JSON`);
    }
    const hoverPath = path.join(imagesDir, item.hover.key);
    if (!(await exists(hoverPath))) {
      warnings.push(`directory/${name}: missing hover file for key "${item.hover.key}"`);
    }
  }
}

console.log(
  `catalogs:check OK — archive ${archive.order.length} items; branding/trabalhos parsed.`
);
if (warnings.length) {
  console.warn('Warnings:');
  for (const w of warnings) {
    console.warn(`  - ${w}`);
  }
}
