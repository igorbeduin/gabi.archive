/**
 * Captura o canvas do HaloTitle no Storybook para iteração visual.
 * Uso: node scripts/halo-screenshot.mjs [storyId] [outPath]
 */

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const storyId = process.argv[2] ?? 'components-halotitle--reference-about-me';
const outPath =
  process.argv[3] ?? path.join('/tmp', `halo-${storyId.replace(/[^a-z0-9-]/gi, '_')}.png`);

mkdirSync(path.dirname(outPath), { recursive: true });

const url = `http://localhost:6006/iframe.html?id=${storyId}&viewMode=story`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);

const target =
  (await page.locator('.halo-title').first().elementHandle()) ??
  (await page.locator('#storybook-root').elementHandle());

if (!target) {
  throw new Error('HaloTitle / story root not found');
}

await target.screenshot({ path: outPath });
await browser.close();
console.log(outPath);
