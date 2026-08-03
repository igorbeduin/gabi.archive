import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ASSETS_DIR = '/home/igorbeduin/Projects/gabi.archive/assets';
const PUBLIC_DIR = path.resolve(__dirname, '../public');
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

  // Copy original (PNG/JPG)
  await fs.copyFile(srcPath, path.join(destDir, filename));
  console.log(`Copied: ${filename}`);

  // Skip small decoratives or non-images for webp conversion
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
    try {
      const stats = await fs.stat(srcPath);
      if (stats.size > 102400) {
        // Only convert if > 100KB for WebP, just a basic heuristic, or convert all
        await sharp(srcPath)
          .webp({ quality: 80 })
          .toFile(path.join(destDir, `${basename}.webp`));
        console.log(`Converted to WebP: ${basename}.webp`);

        // ResponsiveImage.astro tenta <source type="image/avif"> antes do
        // WebP (item 7.20/M6-03) — sem o arquivo aqui, navegadores com
        // suporte a AVIF ficam sem imagem, já que <picture> não recua para
        // a próxima fonte quando o arquivo escolhido falha em carregar.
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
  await ensureDirs();

  // Mapping from original assets to destinations
  const assetMap = [
    { src: 'flores_video.gif', dest: 'videos/hover/leticia.gif' }, // Using GIF directly
    { src: 'flores_video-3.gif', dest: 'videos/hover/langart.gif' },
    { src: 'gif gabi.gif', dest: 'videos/showcase/gabi.gif' },
    { src: 'chaveiro.png', dest: 'images/archive/chaveiro.png' },
    { src: 'coelho_full.png', dest: 'images/archive/coelho_full.png' },
    { src: 'coelho_head.png', dest: 'images/archive/coelho_head.png' },
    { src: 'estrelinha.png', dest: 'images/estrelinha.png' }, // Decorativo
    { src: 'g.png', dest: 'images/g.png' }, // Decorativo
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
