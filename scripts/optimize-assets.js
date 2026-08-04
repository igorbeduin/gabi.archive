import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * Resolve the raw-assets directory without hardcoding a machine path.
 *
 * Priority:
 * 1. CLI arg: `node scripts/optimize-assets.js /path/to/assets`
 * 2. Env: `GABI_ASSETS_DIR` or `ASSETS_DIR`
 * 3. Sibling wrapper: `../assets` (Projects layout: assets/ beside repo/)
 * 4. In-repo fallback: `./assets`
 */
function resolveAssetsDir() {
  const fromCli = process.argv[2];
  if (fromCli) {
    return path.resolve(fromCli);
  }

  const fromEnv = process.env.GABI_ASSETS_DIR || process.env.ASSETS_DIR;
  if (fromEnv) {
    return path.resolve(fromEnv);
  }

  const home = process.env.HOME || process.env.USERPROFILE || '';
  const candidates = [
    // Canonical workspace layout from PROJECT_HUB (assets live beside `repo/`).
    home ? path.join(home, 'Projects', 'gabi.archive', 'assets') : null,
    path.resolve(REPO_ROOT, '../assets'),
    path.resolve(REPO_ROOT, 'assets'),
  ].filter(Boolean);
  return candidates.find((dir) => existsSync(dir)) ?? candidates[0];
}

const ASSETS_DIR = resolveAssetsDir();
const PUBLIC_DIR = path.resolve(REPO_ROOT, 'public');
const IMAGES_DIR = path.join(PUBLIC_DIR, 'images');
const VIDEOS_DIR = path.join(PUBLIC_DIR, 'videos');

async function ensureDirs() {
  const dirs = [
    IMAGES_DIR,
    path.join(IMAGES_DIR, 'archive'),
    path.join(IMAGES_DIR, 'showcase'),
    VIDEOS_DIR,
    path.join(VIDEOS_DIR, 'hover'),
    path.join(VIDEOS_DIR, 'showcase'),
  ];
  for (const dir of dirs) {
    await fs.mkdir(dir, { recursive: true });
  }
}

async function optimizeImage(srcPath, destDir, filename) {
  const ext = path.extname(filename);
  const basename = path.basename(filename, ext);

  await fs.copyFile(srcPath, path.join(destDir, filename));
  console.log(`Copied: ${filename}`);

  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
    try {
      const stats = await fs.stat(srcPath);
      if (stats.size > 102400) {
        await sharp(srcPath)
          .webp({ quality: 80 })
          .toFile(path.join(destDir, `${basename}.webp`));
        console.log(`Converted to WebP: ${basename}.webp`);

        await sharp(srcPath)
          .avif({ quality: 60 })
          .toFile(path.join(destDir, `${basename}.avif`));
        console.log(`Converted to AVIF: ${basename}.avif`);
      }
    } catch (e) {
      console.error(`Error converting ${filename}:`, e.message);
    }
  }
}

async function run() {
  console.log('Starting asset optimization...');
  console.log(`Assets source: ${ASSETS_DIR}`);

  try {
    await fs.access(ASSETS_DIR);
  } catch {
    console.error(
      [
        `Assets directory not found: ${ASSETS_DIR}`,
        'Pass a path as the first CLI argument, or set GABI_ASSETS_DIR / ASSETS_DIR.',
        'Example: npm run assets:optimize -- /path/to/gabi.archive/assets',
      ].join('\n')
    );
    process.exitCode = 1;
    return;
  }

  await ensureDirs();

  const assetMap = [
    { src: 'flores_video.gif', dest: 'videos/hover/leticia.gif' },
    { src: 'flores_video-3.gif', dest: 'videos/hover/langart.gif' },
    { src: 'gif gabi.gif', dest: 'videos/showcase/gabi.gif' },
    { src: 'chaveiro.png', dest: 'images/archive/chaveiro.png' },
    { src: 'coelho_full.png', dest: 'images/archive/coelho_full.png' },
    { src: 'coelho_head.png', dest: 'images/archive/coelho_head.png' },
    { src: 'estrelinha.png', dest: 'images/estrelinha.png' },
    { src: 'g.png', dest: 'images/g.png' },
    { src: 'panel.png', dest: 'images/showcase/panel.png' },
    { src: 'polaroid.png', dest: 'images/archive/polaroid.png' },
    { src: 'relogio.png', dest: 'images/archive/relogio.png' },
  ];

  for (const item of assetMap) {
    const srcPath = path.join(ASSETS_DIR, item.src);
    const destPath = path.join(PUBLIC_DIR, item.dest);
    const destDir = path.dirname(destPath);
    const filename = path.basename(destPath);

    try {
      await fs.access(srcPath);
      if (item.src.endsWith('.gif')) {
        await fs.copyFile(srcPath, destPath);
        console.log(`Copied GIF: ${filename}`);
      } else {
        await optimizeImage(srcPath, destDir, filename);
      }
    } catch (e) {
      console.log(`Missing or error with asset: ${item.src} - ${e.message}`);
    }
  }

  console.log('Asset optimization complete.');
}

run();
