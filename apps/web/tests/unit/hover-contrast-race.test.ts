import { describe, expect, it, vi } from 'vitest';
import { bindHoverContrast } from '../../src/lib/hover-contrast';

/**
 * Hover rápido entre itens (#656): a amostra agora espera a decodificação fora do thread
 * principal, então a resposta de um item antigo pode chegar depois da do item atual. O token do
 * `bindHoverContrast` descarta a resposta velha. Arquivo próprio porque o `bindHoverContrast`
 * liga uma vez por módulo.
 */

const answers = new Map<string, (dark: boolean) => void>();

vi.mock('../../src/lib/hover-luminance', () => ({
  areHoverRegionsDark: (src: string, options: { regions: readonly unknown[] }) =>
    new Promise<boolean[]>((resolve) => {
      answers.set(src, (dark) => resolve(options.regions.map(() => dark)));
    }),
}));

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('bindHoverContrast com amostras fora de ordem (#656)', () => {
  it('a amostra de um hover que já saiu não pinta os controles', async () => {
    const control = document.createElement('a');
    document.body.append(control);
    bindHoverContrast(() => [control]);

    window.dispatchEvent(new CustomEvent('video-play', { detail: { src: 'hover/escura.jpg' } }));
    await flush();
    window.dispatchEvent(new CustomEvent('video-play', { detail: { src: 'hover/clara.jpg' } }));
    await flush();

    // A atual responde primeiro; a antiga (escura) chega por último e é descartada.
    answers.get('hover/clara.jpg')?.(false);
    await flush();
    answers.get('hover/escura.jpg')?.(true);
    await flush();
    expect(control.dataset.hoverBg).toBe('light');

    // Saiu do hover antes da amostra: nada é aplicado.
    window.dispatchEvent(new CustomEvent('video-play', { detail: { src: 'hover/outra.jpg' } }));
    await flush();
    window.dispatchEvent(new CustomEvent('video-stop'));
    answers.get('hover/outra.jpg')?.(true);
    await flush();
    expect(control.hasAttribute('data-hover-bg')).toBe(false);
    control.remove();
  });
});
