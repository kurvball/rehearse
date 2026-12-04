import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';

// The ten page types of Kurvball's docs standard: every page is exactly one, and says which in its frontmatter.
// A stand-in for the schema Ashlar is writing; swap it for that one when it lands.
const PAGE_TYPES = [
  'overview',
  'get-started',
  'tutorial',
  'concept',
  'guide',
  'recipe',
  'reference',
  'example',
  'upgrade',
  'changelog',
] as const;

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    schema: docsSchema({
      extend: z.object({ type: z.enum(PAGE_TYPES), description: z.string().min(1) }),
    }),
  }),
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
