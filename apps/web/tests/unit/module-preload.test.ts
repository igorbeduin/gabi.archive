import { describe, expect, it } from 'vitest';
import { preloadDependencies, RUM_CLIENT_CHUNK } from '../../src/lib/module-preload';

// Plugin `gabi:rum-without-modulepreload` do `astro.config.mjs` (#550).
describe('preload dos import() (#550)', () => {
  it('reconhece só o pedaço do rum-client', () => {
    expect(RUM_CLIENT_CHUNK.test('_astro/rum-client.DpDdPVPF.js')).toBe(true);
    expect(RUM_CLIENT_CHUNK.test('rum-client.DpDdPVPF.js')).toBe(true);
    expect(RUM_CLIENT_CHUNK.test('_astro/foo-rum-client.x.js')).toBe(false);
    expect(RUM_CLIENT_CHUNK.test('_astro/rum-client-x.js')).toBe(false);
    expect(RUM_CLIENT_CHUNK.test('_astro/rum-sample.abc.js')).toBe(false);
  });

  it('tira o preload do rum-client e mantém o dos efeitos', () => {
    const deps = ['_astro/src.Dg8QDqh-.js', '_astro/resolve-url.BTGhWbqN.js'];
    expect(preloadDependencies('_astro/rum-client.DpDdPVPF.js', deps)).toEqual([]);
    const effect = ['_astro/tilt-on-scroll.BctyvCs4.js', '_astro/gsap.DlW5acGO.js'];
    expect(preloadDependencies('_astro/tilt-on-scroll.BctyvCs4.js', effect)).toEqual(effect);
  });
});
