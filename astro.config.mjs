// @ts-check

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// https://astro.build/config
export default defineConfig({
  site: 'https://gabi.archive',
  vite: {
    css: {
      preprocessorOptions: {
        scss: {
          additionalData: `@use "${path.join(__dirname, 'src/styles/_variables.scss').replace(/\\/g, '/')}" as *; @use "${path.join(__dirname, 'src/styles/_typography.scss').replace(/\\/g, '/')}" as *;`,
        },
      },
    },
  },
});
