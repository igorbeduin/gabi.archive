import { describe, expect, it } from 'vitest';
import { archiveDateLine, archiveTitleLine } from '../../src/lib/archive-label';

describe('etiqueta do Acervo (#356)', () => {
  it('termina o ano em ponto, como no Figma', () => {
    expect(archiveDateLine('2026')).toBe('2026.');
    expect(archiveDateLine('2026,')).toBe('2026.');
    expect(archiveDateLine('2026.')).toBe('2026.');
  });

  it('sem ano no banco, não mostra linha de ano', () => {
    expect(archiveDateLine('')).toBe('');
    expect(archiveDateLine('  ')).toBe('');
    expect(archiveDateLine(undefined)).toBe('');
  });

  it('termina o título em ponto sem dobrá-lo', () => {
    expect(archiveTitleLine('Zine Soft and Gentle')).toBe('Zine Soft and Gentle.');
    expect(archiveTitleLine('Zine Soft and Gentle.')).toBe('Zine Soft and Gentle.');
  });
});
