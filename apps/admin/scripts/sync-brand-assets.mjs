#!/usr/bin/env node
/**
 * Copy brand fonts + favicon from the public web app so the admin Pages
 * deploy is self-contained.
 */
import { cpSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB_PUBLIC = path.resolve(ROOT, '../web/public');
const DEST = path.join(ROOT, 'public');

mkdirSync(path.join(DEST, 'fonts'), { recursive: true });
cpSync(path.join(WEB_PUBLIC, 'fonts'), path.join(DEST, 'fonts'), { recursive: true });
for (const file of ['favicon.svg', 'favicon.ico', 'favicon-32x32.png']) {
  cpSync(path.join(WEB_PUBLIC, file), path.join(DEST, file));
}
console.log('sync-brand-assets: fonts + favicon copied from @gabi/web');
