import { describe, expect, it } from 'vitest';
import { parseShowcaseCase, ShowcaseMediaItemSchema } from '../src/index';

/** #374 — `fullWidth` é obsoleto: aceito nos documentos antigos do R2, nunca acrescentado. */

const base = { title: 'Langart', slug: 'langart', category: 'branding' } as const;

describe('fullWidth aposentado (#374)', () => {
  it('um case antigo com fullWidth: false continua válido', () => {
    const parsed = parseShowcaseCase({
      ...base,
      media: [{ type: 'image', src: 'showcase/langart-01.jpg', fullWidth: false }],
    });
    expect(parsed.media).toHaveLength(1);
  });

  it('a leitura não acrescenta fullWidth a uma mídia que não o tem', () => {
    const item = ShowcaseMediaItemSchema.parse({ type: 'video', src: 'showcase/langart-02.mp4' });
    expect(item).not.toHaveProperty('fullWidth');
  });
});
