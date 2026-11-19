import { afterEach, describe, expect, it, vi } from 'vitest';
import { bindHoverContrast } from '../../src/lib/hover-contrast';

// Amostra do hover sob demanda (#550): sem o módulo (rede), o `import()` falha. Arquivo próprio
// porque o `bindHoverContrast` liga uma vez por módulo.
vi.mock('../../src/lib/hover-luminance', () => {
  throw new Error('rede');
});

describe('bindHoverContrast sem o módulo da amostra (#550)', () => {
  const unhandled = vi.fn();
  afterEach(() => {
    process.off('unhandledRejection', unhandled);
  });

  it('o hover segue sem cor de contraste e sem rejeição solta', async () => {
    process.on('unhandledRejection', unhandled);
    const control = document.createElement('a');
    document.body.append(control);
    bindHoverContrast(() => [control]);

    window.dispatchEvent(new CustomEvent('video-play', { detail: { src: 'hover/x.jpg' } }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(unhandled).not.toHaveBeenCalled();
    expect(control.hasAttribute('data-hover-bg')).toBe(false);
    control.remove();
  });
});
