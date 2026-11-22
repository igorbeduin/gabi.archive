import { describe, expect, it } from 'vitest';
import { FLOWER_VARIANT_CLASSES, flowerVariantClass } from '../../src/lib/nav-flower';

// Variante da flor do menu por fundo de página (#355).
describe('flowerVariantClass', () => {
  it('usa o contorno preto no rosa do About', () => {
    expect(flowerVariantClass('pink')).toBe('nav-trigger--outline-dark');
  });

  it('usa o contorno branco no fundo quase-preto da 404', () => {
    expect(flowerVariantClass('dark')).toBe('nav-trigger--outline-light');
  });

  it('usa o contorno rosa no preto puro do Contato (#627)', () => {
    expect(flowerVariantClass('black')).toBe('nav-trigger--outline-pink');
  });

  it('mantém a flor rosa preenchida no fundo claro ou sem fundo', () => {
    expect(flowerVariantClass('light')).toBeNull();
    expect(flowerVariantClass(undefined)).toBeNull();
  });

  it('só devolve classes que o sincronismo do persist conhece', () => {
    for (const bg of ['pink', 'dark', 'black']) {
      expect(FLOWER_VARIANT_CLASSES).toContain(flowerVariantClass(bg));
    }
  });
});
