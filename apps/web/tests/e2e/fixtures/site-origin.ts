/**
 * A origem que o build do E2E anunciou (#653), lida como o `astro.config.mjs` a lê
 * (`buildSiteOrigin`): o `apps/web/.env*` com o ambiente por cima. Fora do `fixtures/test.ts` para
 * só as specs de SEO carregarem o Vite.
 */
import { join } from 'node:path';
import { buildSiteOrigin } from '../../../src/lib/build-site-origin';

export const SITE_ORIGIN = buildSiteOrigin(join(import.meta.dirname, '../../..'));
