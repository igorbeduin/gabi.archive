import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'zod';

const showcaseCollection = defineCollection({
  loader: glob({ pattern: '**/[^_]*.json', base: './src/content/showcase' }),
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
      })
    ),
    videoPreview: z.string().optional(),
  }),
});

export const collections = {
  showcase: showcaseCollection,
};
