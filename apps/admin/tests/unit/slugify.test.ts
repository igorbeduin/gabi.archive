import { isProjectSlug } from '@gabi/catalog';
import { describe, expect, it } from 'vitest';
import { slugify } from '../../src/lib/media-keys';

// O slug que o admin gera segue a regra do índice (#205): o corte em 72 não deixa hífen no fim.

describe('slugify', () => {
  it('gera slugs que o índice aceita, inclusive quando o corte cai num hífen', () => {
    for (const title of [
      'Estúdio Aurora',
      'Fylhas do Dragão!',
      `${'a'.repeat(71)} b`,
      `${'a'.repeat(72)}-b`,
      ' -- ',
    ]) {
      const slug = slugify(title);
      expect(slug.length, title).toBeLessThanOrEqual(72);
      expect(isProjectSlug(slug), `${title} → ${slug}`).toBe(true);
    }
    expect(slugify(`${'a'.repeat(71)} b`)).toBe('a'.repeat(71));
  });
});
