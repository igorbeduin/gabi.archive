import { describe, expect, it, vi } from 'vitest';
import { bindHoverContrast } from '../../src/lib/hover-contrast';

/**
 * Cada controle do canto recebe a cor da sua própria região (#757). Até a #757 a fileira dividia
 * uma amostra só (a união dos retângulos), e no celular ela passa por cima de fundos diferentes.
 * Arquivo próprio porque o `bindHoverContrast` liga uma vez por módulo.
 */

type Region = { x: number; y: number; width: number; height: number } | null;
const calls: Region[][] = [];

vi.mock('../../src/lib/hover-luminance', () => ({
  // Escuro só atrás do que começa à direita de x = 290 (a casinha e o globo na Langart, no celular).
  areHoverRegionsDark: async (_src: string, options: { regions: readonly Region[] }) => {
    calls.push([...options.regions]);
    return options.regions.map((region) => (region ? region.x >= 290 : false));
  },
}));

function control(rect: { x: number; y: number; width: number; height: number }) {
  const el = document.createElement('a');
  el.getBoundingClientRect = () => DOMRect.fromRect(rect);
  document.body.append(el);
  return el;
}

describe('bindHoverContrast com uma amostra por controle (#757)', () => {
  it('cada controle fica com a cor do fundo atrás dele; o escondido, com a da fileira', async () => {
    const voltar = control({ x: 232, y: 19, width: 54, height: 20 });
    const casinha = control({ x: 297, y: 16, width: 26, height: 26 });
    const globo = control({ x: 335, y: 16, width: 42, height: 26 });
    const musica = control({ x: 0, y: 0, width: 0, height: 0 });
    bindHoverContrast(() => [voltar, casinha, globo, musica]);

    window.dispatchEvent(new CustomEvent('video-play', { detail: { src: 'hover/langart.jpg' } }));
    await vi.waitFor(() => expect(voltar.dataset.hoverBg).toBeDefined());

    expect(voltar.dataset.hoverBg).toBe('light');
    expect(casinha.dataset.hoverBg).toBe('dark');
    expect(globo.dataset.hoverBg).toBe('dark');
    // O player escondido (0×0) é amostrado na fileira visível inteira (começa no "voltar").
    expect(musica.dataset.hoverBg).toBe('light');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[3]).toEqual({ x: 232, y: 16, width: 145, height: 26 });
    for (const el of [voltar, casinha, globo, musica]) {
      el.remove();
    }
  });
});
