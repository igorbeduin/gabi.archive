#!/usr/bin/env node
/**
 * Prunes remote-hosted assets from `dist/` after `astro build`.
 * This prevents bundling heavy images/videos into Cloudflare Pages output
 * when they are being served from Cloudflare R2 / CDN via `PUBLIC_MEDIA_BASE_URL`.
 *
 * Usage:
 *   node scripts/prune-dist-assets.mjs [--all] [--force]
 */
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_IMAGES = path.join(ROOT, 'dist/images');

const args = process.argv.slice(2);
const pruneAll = args.includes('--all');
const force = args.includes('--force');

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
  return '';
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
  const hasRemoteBase = Boolean(mediaBaseUrl);

  if (!hasRemoteBase && !force) {
    console.log(
      'ℹ️ prune-dist-assets: PUBLIC_MEDIA_BASE_URL não está configurado e --force não foi passado. Mantendo assets em dist/.'
    );
    return;
  }

  console.log(`\n📦 Otimizando bundle de produção (dist/)... [R2 Base: ${mediaBaseUrl}]`);

  const targets = [
    { path: path.join(DIST_IMAGES, 'archive'), label: 'images/archive (servido via R2)' },
  ];

  if (pruneAll) {
    targets.push(
      { path: path.join(DIST_IMAGES, 'hover'), label: 'images/hover' },
      { path: path.join(DIST_IMAGES, 'showcase'), label: 'images/showcase' },
      { path: path.join(ROOT, 'dist/videos'), label: 'videos/' }
    );
  }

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
