import { defineCollection } from 'astro:content';
import { ImageFormatSchema } from '@gabi/catalog';
import { fetchShowcaseCase, listShowcaseSlugs } from '@gabi/catalog/fetch';
import type { Loader } from 'astro/loaders';
import { z } from 'zod';

/**
 * The Showcase collection is loaded from the media database (ADR 010) instead
 * of a folder of JSON files: R2 when it answers, `packages/catalog/db` as the
 * fallback. The collection contract itself is unchanged (ADR 005), so
 * `getCollection('showcase')` keeps working.
 *
 * R2 exposes no public listing, which is why enumeration goes through
 * `catalogs/db.json`.
 */
function showcaseFromDatabase(): Loader {
  return {
    name: 'gabi-media-database',
    load: async ({ store, parseData, generateDigest, logger }) => {
      const slugs = await listShowcaseSlugs();
      store.clear();

      for (const slug of slugs) {
        const entry = await fetchShowcaseCase(slug);
        if (!entry) {
          logger.warn(`showcase: "${slug}" is indexed but its document is missing`);
          continue;
        }
        const data = await parseData({ id: slug, data: entry });
        store.set({ id: slug, data, digest: generateDigest(data) });
      }

      logger.info(`showcase: ${store.keys().length} cases loaded`);
    },
  };
}

const showcaseCollection = defineCollection({
  loader: showcaseFromDatabase(),
  schema: z.object({
    title: z.string(),
    slug: z.string(),
    category: z.enum(['branding', 'trabalhos']),
    description: z.string().optional(),
    media: z.array(
      z.object({
        type: z.enum(['image', 'video', 'gif']),
        src: z.string(),
        alt: z.string(),
        fullWidth: z.boolean().default(true),
        // Dimensões reais do arquivo, para o <img>/<ResponsiveImage> reservar
        // o espaço certo antes do carregamento (item 7.20 do hub). Opcional
        // porque só se aplica a `type: 'image'` — vídeo e GIF já enchem a
        // largura via `.showcase-media__video/__image` no CSS.
        width: z.number().optional(),
        height: z.number().optional(),
        // Derivados existentes ao lado do fallback, com o mesmo enum do
        // contrato em @gabi/catalog. Ausente = os dois, como o ingest gera.
        formats: z.array(ImageFormatSchema).optional(),
      })
    ),
    videoPreview: z.string().optional(),
  }),
});

export const collections = {
  showcase: showcaseCollection,
};
