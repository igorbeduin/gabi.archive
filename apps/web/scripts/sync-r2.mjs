#!/usr/bin/env node
/**
 * Synchronizes local assets to a Cloudflare R2 bucket.
 * Fast direct API upload using Wrangler credentials or CLI fallback.
 *
 * Usage:
 *   node scripts/sync-r2.mjs [bucket-name] [--all] [--archive-only]
 *   npm run assets:r2:sync
 *   npm run assets:r2:sync:all
 *
 * Default mode uploads catalog media used in production:
 *   public/images/archive, public/images/hover, public/images/showcase
 * `--all` uploads every file under public/images.
 * `--archive-only` limits sync to public/images/archive.
 */
import { spawn } from 'node:child_process';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_IMAGES_DIR = path.join(ROOT, 'public/images');

const MIME_MAP = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.json': 'application/json',
};

const DEFAULT_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const args = process.argv.slice(2);
const syncAll = args.includes('--all');
const archiveOnly = args.includes('--archive-only');
const bucketArg = args.find((a) => !a.startsWith('--'));
const BUCKET_NAME = bucketArg || process.env.R2_BUCKET_NAME || 'gabi-archive-media';
const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || '370d5c101aea1e534bbffe2ef0c7850c';

/** Catalog media prefixes required by admin + public pages when R2 is the source of truth. */
const DEFAULT_MEDIA_PREFIXES = ['archive', 'hover', 'showcase'];

/**
 * Direct R2 REST uploads require an API Token with R2 write scope.
 * Wrangler OAuth tokens often lack that scope (HTTP 401), so only use
 * CLOUDFLARE_API_TOKEN when explicitly set; otherwise fall back to CLI.
 */
async function getAuthToken() {
  if (process.env.CLOUDFLARE_API_TOKEN?.trim()) {
    return process.env.CLOUDFLARE_API_TOKEN.trim();
  }
  return null;
}

async function collectFiles(dir, baseDir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(fullPath, baseDir)));
    } else if (entry.isFile()) {
      const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');
      const ext = path.extname(entry.name).toLowerCase();
      files.push({
        fullPath,
        key: relPath,
        ext,
        contentType: MIME_MAP[ext] || 'application/octet-stream',
      });
    }
  }

  return files;
}

async function uploadFileDirect(token, bucket, file) {
  const fileBuffer = await readFile(file.fullPath);
  const url = `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT_ID}/r2/buckets/${bucket}/objects/${file.key}`;

  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': file.contentType,
      'Content-Length': String(fileBuffer.byteLength),
      'cf-r2-cache-control': DEFAULT_CACHE_CONTROL,
    },
    body: fileBuffer,
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Cloudflare API HTTP ${res.status}: ${errText}`);
  }
}

function uploadFileCli(bucket, file) {
  return new Promise((resolve, reject) => {
    const objectPath = `${bucket}/${file.key}`;
    const cmdArgs = [
      'wrangler',
      'r2',
      'object',
      'put',
      objectPath,
      `--file=${file.fullPath}`,
      `--content-type=${file.contentType}`,
      `--cache-control=${DEFAULT_CACHE_CONTROL}`,
      '--remote',
    ];

    const proc = spawn('npx', cmdArgs, {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });

    let stderr = '';
    proc.stderr.on('data', (d) => {
      stderr += d.toString();
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Failed to upload ${file.key}: ${stderr.trim()}`));
      }
    });
  });
}

async function runQueue(items, concurrency, fn, onProgress) {
  let index = 0;
  let completed = 0;

  async function worker() {
    while (index < items.length) {
      const current = items[index++];
      await fn(current);
      completed++;
      onProgress(completed, items.length, current);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
}

async function collectDefaultMediaFiles() {
  const files = [];
  for (const prefix of DEFAULT_MEDIA_PREFIXES) {
    const dir = path.join(PUBLIC_IMAGES_DIR, prefix);
    try {
      await stat(dir);
    } catch {
      console.warn(`⚠️ Diretório ausente, pulando: public/images/${prefix}`);
      continue;
    }
    files.push(...(await collectFiles(dir, PUBLIC_IMAGES_DIR)));
  }
  return files;
}

async function main() {
  let files;
  let originLabel;
  let modeLabel;

  if (syncAll) {
    originLabel = path.relative(ROOT, PUBLIC_IMAGES_DIR);
    modeLabel = 'Todos os assets de public/images';
    try {
      await stat(PUBLIC_IMAGES_DIR);
    } catch {
      console.error(`❌ Diretório não encontrado: ${PUBLIC_IMAGES_DIR}`);
      process.exit(1);
    }
    files = await collectFiles(PUBLIC_IMAGES_DIR, PUBLIC_IMAGES_DIR);
  } else if (archiveOnly) {
    const targetDir = path.join(PUBLIC_IMAGES_DIR, 'archive');
    originLabel = path.relative(ROOT, targetDir);
    modeLabel = 'Apenas assets do Acervo (public/images/archive)';
    try {
      await stat(targetDir);
    } catch {
      console.error(`❌ Diretório não encontrado: ${targetDir}`);
      process.exit(1);
    }
    files = await collectFiles(targetDir, PUBLIC_IMAGES_DIR);
  } else {
    originLabel = DEFAULT_MEDIA_PREFIXES.map((p) => `public/images/${p}`).join(', ');
    modeLabel = 'Mídias de catálogo (archive + hover + showcase)';
    files = await collectDefaultMediaFiles();
  }

  console.log(`\n🚀 Sincronização Cloudflare R2`);
  console.log(`📦 Bucket: ${BUCKET_NAME}`);
  console.log(`📂 Origem: ${originLabel}`);
  console.log(`🎯 Modo: ${modeLabel}\n`);

  if (files.length === 0) {
    console.log('ℹ️ Nenhum arquivo encontrado para sincronizar.');
    return;
  }

  const token = await getAuthToken();
  const useDirectApi = Boolean(token);

  console.log(
    `📡 Método de envio: ${useDirectApi ? 'Cloudflare REST API (alta velocidade)' : 'Wrangler CLI'}`
  );
  console.log(`📤 Enviando ${files.length} arquivos...`);
  const startTime = Date.now();

  try {
    const concurrency = useDirectApi ? 12 : 4;
    const uploader = useDirectApi
      ? (file) => uploadFileDirect(token, BUCKET_NAME, file)
      : (file) => uploadFileCli(BUCKET_NAME, file);

    await runQueue(files, concurrency, uploader, (done, total, file) => {
      const pct = Math.round((done / total) * 100);
      console.log(`  [${done}/${total}] (${pct}%) Uploaded: ${file.key}`);
    });

    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`\n✅ Sincronização concluída com sucesso em ${elapsedSec}s!`);
    console.log(`💡 URL pública dos assets:`);
    console.log(`   https://pub-6921d3c03c0a4b3ba78f8d782cb25163.r2.dev`);
  } catch (error) {
    console.error(`\n❌ Erro durante o upload:`, error.message);
    process.exit(1);
  }
}

main();
