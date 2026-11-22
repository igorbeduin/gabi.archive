import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * #450 — todas as telas de edição do admin seguem o padrão do Acervo (tabela + modal). A grade de
 * cartões (`.board__card*`) e a ficha na coluna da direita (`.inspector*`, `data-inspector`) do
 * layout antigo não podem voltar ao código do admin: nem no markup, nem no CSS, nem no JS.
 *
 * #487 — os campos comuns aos modais e a Sobre e contato (que não tem modal) usam o prefixo neutro
 * `edit-form__` (rótulo, dica e o par PT/EN); `dialog-form__*` fica só para o que é do modal.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const adminSrc = path.resolve(here, '../../src');

const LEGACY_PATTERN = /board__card|inspector/i;
const SHARED_FIELD_AS_DIALOG = /dialog-form__(label|hint|locales|locale)\b/;

/** Todo código de `apps/admin/src`: markup, estilo e script, inclusive `.js`/`.css` (#487). */
const SOURCE_EXTENSIONS = /\.(astro|ts|tsx|mts|js|mjs|cjs|jsx|scss|css)$/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      return sourceFiles(full);
    }
    return SOURCE_EXTENSIONS.test(name) ? [full] : [];
  });
}

function linesMatching(pattern: RegExp): string[] {
  return sourceFiles(adminSrc).flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        pattern.test(line) ? [`${path.relative(adminSrc, file)}:${index + 1}`] : []
      )
  );
}

describe('layout antigo dos quadros do admin', () => {
  it('nenhum arquivo de apps/admin/src cita a grade de cartões nem a ficha antigas', () => {
    expect(linesMatching(LEGACY_PATTERN)).toEqual([]);
  });

  it('os campos comuns aos modais e a Sobre e contato usam edit-form__, não dialog-form__ (#487)', () => {
    expect(linesMatching(SHARED_FIELD_AS_DIALOG)).toEqual([]);
  });
});
