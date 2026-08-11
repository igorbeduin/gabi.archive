/**
 * Captura o canvas do HaloTitle no Storybook para iteração visual.
 * Uso: node scripts/halo-screenshot.mjs [storyId] [outPath] [--hover]
 */

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2).filter((a) => a !== '--hover');
const hover = process.argv.includes('--hover');
const storyId = args[0] ?? 'components-halotitle--reference-about-me';
const outPath = args[1] ?? path.join('/tmp', `halo-${storyId.replace(/[^a-z0-9-]/gi, '_')}.png`);

mkdirSync(path.dirname(outPath), { recursive: true });

const url = `http://localhost:6006/iframe.html?id=${storyId}&viewMode=story`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(1000);

const halo = page.locator('.halo-title').first();
await halo.waitFor({ state: 'visible', timeout: 15000 });

if (hover) {
  await halo.hover();
  await page.waitForTimeout(400);
}

// Pad around the title so lifted halo + ghost perimeter are in frame.
const box = await halo.boundingBox();
if (!box) {
  throw new Error('HaloTitle bounding box not found');
}
const pad = 80;
await page.screenshot({
  path: outPath,
  clip: {
    x: Math.max(0, box.x - pad),
    y: Math.max(0, box.y - pad),
    width: box.width + pad * 2,
    height: box.height + pad * 2 + (hover ? 40 : 0),
  },
});
await browser.close();
console.log(outPath);
