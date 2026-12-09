// @ts-check

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cloudflare from '@astrojs/cloudflare';
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';
import { buildSiteOrigin } from './src/lib/build-site-origin.ts';
import { catalogAliases } from './src/lib/catalog-aliases.ts';
import { preloadDependencies } from './src/lib/module-preload.ts';
import { productionBaseProblems } from './src/lib/production-base.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Aliases do `@gabi/catalog` para o fonte, gerados do `exports` do pacote (#561). No cliente só
 * entram os subpaths sem zod: `/locale`, `/hex-color`, `/db-paths`, `/resolve-url`, `/site-colors`,
 * `/sparkles` e `/sparkle-motion`. `/schemas` leva zod e só entra no cliente por `import()` tardio
 * (#788); `/fetch` e `/ingest` levam Node e nunca entram no cliente, só como `import type`.
 * `catalogAliases` derruba o config se o `exports` sair do formato esperado.
 */
const CATALOG_DIR = path.resolve(__dirname, '../../packages/catalog');
const CATALOG_EXPORTS = JSON.parse(
  readFileSync(path.join(CATALOG_DIR, 'package.json'), 'utf8')
).exports;

// Um build de produção não sai com o banco ou a mídia em `localhost` (#193). As outras camadas,
// para o `dist` dos E2E (#191) não chegar à produção, estão no `wrangler.jsonc` e na conferência do
// `dist` do `upload:beta` e do `deploy:emergencia`. O `loadEnv` lê os `.env*` de produção e põe o `process.env` por cima, como o
// próprio build.
if (process.env.CLOUDFLARE_ENV === 'production') {
  const problems = productionBaseProblems(loadEnv('production', __dirname, 'PUBLIC_'));
  if (problems.length > 0) {
    throw new Error(`Build de produção recusado (#193):\n- ${problems.join('\n- ')}`);
  }
}

export default defineConfig({
  // A origem que o site anuncia (canonical, og, hreflang, JSON-LD, sitemap e robots; #653): o
  // `DEFAULT_SITE_ORIGIN` de `src/lib/site-origin.ts` (o `workers.dev` de produção até o domínio
  // próprio, #97), ou a `PUBLIC_CANONICAL_ORIGIN` num build pontual. Valor inválido para a config.
  site: buildSiteOrigin(__dirname),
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
    plugins: [
      {
        // O `rum-client` entra só pelo `import()` (#550), sem o `<link rel="modulepreload">` que o
        // ajudante do Vite põe no `<head>` para cada dependência de um `import()`. Os efeitos
        // adiados (`lib/defer-effect.ts`) continuam com ele: o módulo e as dependências (o GSAP)
        // descem juntos, depois da primeira pintura. Plugin, e não `build.modulePreload`: o Astro
        // sobrescreve essa opção com `{ polyfill: false }`; o hook `config` vem depois.
        name: 'gabi:rum-without-modulepreload',
        config: () => ({
          build: {
            modulePreload: {
              polyfill: false,
              resolveDependencies: preloadDependencies,
            },
          },
        }),
      },
    ],
    resolve: {
      alias: catalogAliases(CATALOG_EXPORTS, CATALOG_DIR),
    },
  },
});
