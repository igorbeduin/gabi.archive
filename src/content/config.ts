import { defineCollection, z } from 'astro:content';

const showcaseCollection = defineCollection({
  type: 'data',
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
      })
    ),
    videoPreview: z.string().optional(),
  }),
});

export const collections = {
  showcase: showcaseCollection,
};
