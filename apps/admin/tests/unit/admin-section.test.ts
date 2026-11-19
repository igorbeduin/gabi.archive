import { describe, expect, it } from 'vitest';
import { adminSectionOf } from '../../src/lib/admin-section';

/** #541 — a seção de cada tela (o `data-section` do `<body>`, que dá a cor da tela). */
describe('adminSectionOf (#541)', () => {
  it('cada tela do menu tem a seção do item dela', () => {
    expect(adminSectionOf('/admin')).toBe('archive');
    expect(adminSectionOf('/admin/')).toBe('archive');
    expect(adminSectionOf('/admin/colagens')).toBe('colagens');
    expect(adminSectionOf('/admin/branding')).toBe('branding');
    expect(adminSectionOf('/admin/trabalhos')).toBe('trabalhos');
    expect(adminSectionOf('/admin/music')).toBe('music');
    expect(adminSectionOf('/admin/site/')).toBe('site');
    expect(adminSectionOf('/admin/limpeza')).toBe('limpeza');
  });

  it('o case (`/admin/showcase…`) é de Trabalhos', () => {
    expect(adminSectionOf('/admin/showcase')).toBe('trabalhos');
    expect(adminSectionOf('/admin/showcase/lighthouse')).toBe('trabalhos');
  });

  it('rota desconhecida fica no neutro', () => {
    expect(adminSectionOf('/admin/outra')).toBe('limpeza');
    expect(adminSectionOf('/admin/colagens-velhas')).toBe('limpeza');
  });
});
