// @ts-check

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const stylesDir = path.resolve(__dirname, '../../packages/styles');

export default defineConfig({
  site: 'https://gabi-archive-admin.pages.dev',
  server: {
    port: 4322,
  },
  // A dev toolbar injeta <h1> próprios na página; os E2E rodam em `astro dev`
  // (`dev:e2e`) e pegam `locator('h1')` em modo estrito.
  devToolbar: {
    enabled: process.env.GABI_E2E !== '1',
  },
  vite: {
    resolve: {
      alias: {
        '@gabi/catalog/fetch': path.resolve(
          __dirname,
          '../../packages/catalog/src/fetch-catalog.ts'
        ),
        '@gabi/catalog/ingest': path.resolve(
          __dirname,
          '../../packages/catalog/src/ingest/index.ts'
        ),
        '@gabi/catalog': path.resolve(__dirname, '../../packages/catalog/src/index.ts'),
      },
    },
    css: {
      preprocessorOptions: {
        scss: {
          additionalData: `@use "${path.join(stylesDir, '_variables.scss').replace(/\\/g, '/')}" as *; @use "${path.join(stylesDir, '_typography.scss').replace(/\\/g, '/')}" as *;`,
        },
      },
    },
  },
});
