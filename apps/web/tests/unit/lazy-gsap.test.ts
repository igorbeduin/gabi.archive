import { describe, expect, it, vi } from 'vitest';
import { createGsapLoader, type Gsap } from '../../src/lib/lazy-gsap';

// GSAP sob demanda (#550): um `import()` só, guardado; o que falha libera a próxima tentativa.
const fakeGsap = { version: 'falso' } as unknown as Gsap;

describe('createGsapLoader (#550)', () => {
  it('baixa uma vez só e guarda o GSAP carregado', async () => {
    const importGsap = vi.fn(() => Promise.resolve({ gsap: fakeGsap }));
    const loader = createGsapLoader(importGsap);

    expect(loader.loaded()).toBeNull();
    expect(importGsap).not.toHaveBeenCalled();
    const [first, second] = await Promise.all([loader.load(), loader.load()]);
    expect(first).toBe(fakeGsap);
    expect(second).toBe(fakeGsap);
    expect(loader.loaded()).toBe(fakeGsap);
    await loader.load();
    expect(importGsap).toHaveBeenCalledTimes(1);
  });

  it('depois de uma falha (rede), a próxima chamada tenta de novo', async () => {
    const importGsap = vi
      .fn<() => Promise<{ gsap: Gsap }>>()
      .mockRejectedValueOnce(new Error('rede'))
      .mockResolvedValueOnce({ gsap: fakeGsap });
    const loader = createGsapLoader(importGsap);

    await expect(loader.load()).rejects.toThrow('rede');
    expect(loader.loaded()).toBeNull();
    await expect(loader.load()).resolves.toBe(fakeGsap);
    expect(loader.loaded()).toBe(fakeGsap);
    expect(importGsap).toHaveBeenCalledTimes(2);
  });
});
