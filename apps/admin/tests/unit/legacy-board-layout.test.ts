import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #450 — todas as telas de edição do admin seguem o padrão do Acervo (tabela + modal). A grade de
 * cartões (`.board__card*`) e a ficha na coluna da direita (`.inspector*`, `data-inspector`) do
 * layout antigo não podem voltar ao código do admin: nem no markup, nem no CSS, nem no JS.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const adminSrc = path.resolve(here, '../../src');

const LEGACY_PATTERN = /board__card|inspector/i;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      return sourceFiles(full);
    }
    return /\.(astro|ts|scss)$/.test(name) ? [full] : [];
  });
}

describe('layout antigo dos quadros do admin', () => {
  it('nenhum arquivo de apps/admin/src cita a grade de cartões nem a ficha antigas', () => {
    const hits = sourceFiles(adminSrc).flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          LEGACY_PATTERN.test(line) ? [`${path.relative(adminSrc, file)}:${index + 1}`] : []
        )
    );
    expect(hits).toEqual([]);
  });
});
