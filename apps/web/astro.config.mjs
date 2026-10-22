// @ts-check

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cloudflare from '@astrojs/cloudflare';
import { defineConfig } from 'astro/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const stylesDir = path.resolve(__dirname, '../../packages/styles');

export default defineConfig({
  site: 'https://gabi.archive',
  // Todas as páginas são renderizadas por requisição no Worker, lendo o banco
  // do R2 (ADR 011).
  output: 'server',
  // Vitest (jsdom) carrega este config via getViteConfig; o plugin Vite da
  // Cloudflare rejeita esse ambiente, então os testes unitários ficam sem ele.
  adapter: process.env.VITEST
    ? undefined
    : cloudflare({
        // Sem astro:assets: nada de binding de Cloudflare Images no Worker.
        imageService: 'passthrough',
      }),
  // O site não usa sessões; sem isto o adapter cria um binding KV `SESSION`
  // e o deploy precisa de permissão de KV.
  session: false,
  // PT sem prefixo, EN em `/en/*` com os mesmos slugs (#70, ADR 014).
  i18n: {
    defaultLocale: 'pt',
    locales: ['pt', 'en'],
    routing: { prefixDefaultLocale: false },
  },
  vite: {
    resolve: {
      alias: {
        '@gabi/catalog/fetch': path.resolve(
          __dirname,
          '../../packages/catalog/src/fetch-catalog.ts'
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
