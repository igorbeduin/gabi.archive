#!/usr/bin/env node
/**
 * Prunes remote-hosted assets from `dist/` after `astro build`.
 * This prevents bundling heavy images/videos into Cloudflare Pages output
 * when they are being served from Cloudflare R2 / CDN.
 *
 * Usage:
 *   node scripts/prune-dist-assets.mjs [--force]
 */
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_IMAGES = path.join(ROOT, 'dist/images');
const DEFAULT_R2_MEDIA_BASE = 'https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev';

async function getMediaBaseUrl() {
  if (process.env.PUBLIC_MEDIA_BASE_URL) {
    return process.env.PUBLIC_MEDIA_BASE_URL;
  }
  try {
    const envContent = await readFile(path.join(ROOT, '.env'), 'utf8');
    const match = envContent.match(/^PUBLIC_MEDIA_BASE_URL\s*=\s*["']?([^"'\r\n]+)["']?/m);
    if (match) {
      return match[1].trim();
    }
  } catch {}
  return DEFAULT_R2_MEDIA_BASE;
}

async function removeIfPresent(targetPath, label) {
  try {
    await rm(targetPath, { recursive: true, force: true });
    console.log(`  🧹 Removido do dist/: ${label}`);
    return true;
  } catch (err) {
    console.warn(`  ⚠️ Falha ao remover ${label}:`, err.message);
    return false;
  }
}

async function main() {
  const mediaBaseUrl = await getMediaBaseUrl();

  console.log(`\n📦 Otimizando bundle de produção (dist/)... [R2 Base: ${mediaBaseUrl}]`);

  const targets = [
    { path: path.join(DIST_IMAGES, 'archive'), label: 'images/archive (servido via R2)' },
    { path: path.join(DIST_IMAGES, 'hover'), label: 'images/hover (servido via R2)' },
    { path: path.join(DIST_IMAGES, 'showcase'), label: 'images/showcase (servido via R2)' },
    { path: path.join(DIST_IMAGES, 'branding'), label: 'images/branding (servido via R2)' },
    { path: path.join(DIST_IMAGES, 'trabalhos'), label: 'images/trabalhos (servido via R2)' },
    { path: path.join(DIST_IMAGES, 'videos'), label: 'images/videos (servido via R2)' },
    { path: path.join(ROOT, 'dist/videos'), label: 'videos/ (servido via R2)' },
  ];

  let removedCount = 0;
  for (const target of targets) {
    const ok = await removeIfPresent(target.path, target.label);
    if (ok) {
      removedCount++;
    }
  }

  if (removedCount > 0) {
    console.log('✅ Assets remotos podados com sucesso do build de produção!\n');
  }
}

main();
