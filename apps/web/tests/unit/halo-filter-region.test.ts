import { describe, expect, it } from 'vitest';
import { HALO_FILTER_INK_EM, haloFilterRegion } from '../../src/lib/halo-title';

// #649: a região do filtro do halo acompanha o raio do dilate, o blur e a tinta que vaza da caixa,
// em vez de `-100%` / `300%` (nove vezes a área do título).
describe('haloFilterRegion', () => {
  // Título de /trabalhos a 1920 px: caixa 677 × 144, fonte 129 px, raio 14,24, blur 2,58.
  const box = { width: 677, height: 144 };
  const fontSize = 129;
  const radius = 14.24;
  const std = 2.58;

  it('cobre a caixa mais o raio, 3σ do blur e a folga da tinta, dos quatro lados', () => {
    const region = haloFilterRegion(box, fontSize, radius, std);
    expect(region).not.toBeNull();
    const r = region as NonNullable<typeof region>;
    const pad = radius + 3 * std + HALO_FILTER_INK_EM * fontSize + 2;
    // Arredondada para fora: nunca menor que a folga pedida.
    expect(-Number(r.x) * box.width).toBeGreaterThanOrEqual(pad - 1e-6);
    expect(-Number(r.y) * box.height).toBeGreaterThanOrEqual(pad - 1e-6);
    expect(Number(r.width) * box.width).toBeGreaterThanOrEqual(box.width + 2 * pad - 1e-6);
    expect(Number(r.height) * box.height).toBeGreaterThanOrEqual(box.height + 2 * pad - 1e-6);
    // E justa: no máximo um arredondamento acima.
    expect(Number(r.width) * box.width).toBeLessThan(box.width + 2 * pad + 0.2);
  });

  it('filtra bem menos área que a região antiga de 300% × 300%', () => {
    const r = haloFilterRegion(box, fontSize, radius, std) as NonNullable<
      ReturnType<typeof haloFilterRegion>
    >;
    const area = Number(r.width) * Number(r.height);
    expect(area).toBeLessThan(9 / 3);
  });

  it('devolve null com a caixa vazia (título escondido)', () => {
    expect(haloFilterRegion({ width: 0, height: 144 }, fontSize, radius, std)).toBeNull();
    expect(haloFilterRegion({ width: 677, height: 0 }, fontSize, radius, std)).toBeNull();
  });
});
