#!/usr/bin/env node
/**
 * Parse + invariantes dos catálogos de mídia (Milestone 9).
 * Uso: npm run catalogs:check
 */
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseArchiveManifest,
  parseColagensManifest,
  parseDirectoryManifest,
} from '../../../packages/catalog/src/schemas.ts';

const webRoot = path.join(fileURLToPath(new URL('..', import.meta.url)));
const repoRoot = path.join(webRoot, '../..');
const catalogsDir = path.join(repoRoot, 'packages/catalog/manifests');
const showcaseDir = path.join(webRoot, 'src/content/showcase');
const imagesDir = path.join(webRoot, 'public/images');

const DEFAULT_R2_MEDIA_BASE = 'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev';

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

async function getMediaBaseUrl() {
  if (process.env.PUBLIC_MEDIA_BASE_URL) {
    return process.env.PUBLIC_MEDIA_BASE_URL;
  }
  try {
    const envContent = await readFile(path.join(webRoot, '.env'), 'utf8');
    const match = envContent.match(/^PUBLIC_MEDIA_BASE_URL\s*=\s*["']?([^"'\r\n]+)["']?/m);
    if (match) {
      return match[1].trim();
    }
  } catch {}
  return DEFAULT_R2_MEDIA_BASE;
}

const warnings = [];
const remoteBase = await getMediaBaseUrl();

const colagens = parseColagensManifest(await loadJson('colagens.manifest.json'));
for (const id of colagens.order) {
  const item = colagens.items[id];
  const keyPath = path.join(imagesDir, item.key);
  const withExt = item.ext ? `${keyPath}.${item.ext}` : null;
  const ok =
    Boolean(remoteBase) ||
    (await exists(keyPath)) ||
    (withExt ? await exists(withExt) : false) ||
    (await exists(`${keyPath}.jpg`)) ||
    (await exists(`${keyPath}.webp`)) ||
    (await exists(`${keyPath}.avif`)) ||
    (await exists(`${keyPath}.png`));
  if (!ok) {
    warnings.push(`colagens: missing local file for key "${item.key}" (id ${id})`);
  }
}

const archive = parseArchiveManifest(await loadJson('archive.manifest.json'));
for (const id of archive.order) {
  const item = archive.items[id];
  const keyPath = path.join(imagesDir, item.key);
  const withExt = item.ext ? `${keyPath}.${item.ext}` : null;
  const ok =
    Boolean(remoteBase) ||
    (await exists(keyPath)) ||
    (withExt ? await exists(withExt) : false) ||
    (await exists(`${keyPath}.jpg`)) ||
    (await exists(`${keyPath}.webp`)) ||
    (await exists(`${keyPath}.avif`)) ||
    (await exists(`${keyPath}.png`));
  if (!ok) {
    warnings.push(`archive: missing local file for key "${item.key}" (id ${id})`);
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
  `catalogs:check OK — archive ${archive.order.length} items (${remoteBase ? `R2: ${remoteBase}` : 'local'}); branding/trabalhos parsed; colagens ${colagens.order.length} items.`
);
if (warnings.length) {
  console.warn('Warnings:');
  for (const w of warnings) {
    console.warn(`  - ${w}`);
  }
}
