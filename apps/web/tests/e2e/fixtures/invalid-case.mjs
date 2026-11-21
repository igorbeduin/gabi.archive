// Case inválido só dos E2E do site (#475), servido pelo `catalog-server.mjs`. Não entra no fixture
// do git (`packages/catalog/db/`), que os testes do catálogo exigem válido e que o reindex
// reescreveria. O servidor acrescenta o slug ao `projects` do `db.json` que serve, e nenhuma
// listagem de Directory (Branding, Trabalhos) o cita: nem as páginas nem o sitemap o mostram, então
// as outras specs não o encontram. Só `/showcase/<slug>` o lê, e responde o 503 controlado.

export const INVALID_CASE_SLUG = 'e2e-case-invalido';

/** Valor posto no campo inválido: não pode chegar à página nem ao log. */
export const INVALID_CASE_SENTINEL = 'sentinela-475-vazamento';

export const INVALID_CASE_PATH = `showcase/${INVALID_CASE_SLUG}.json`;

/** O case, com um bloco de texto acima do limite do schema (`SHOWCASE_TEXT_MAX_LENGTH`, ADR 017). */
export function invalidCaseDocument() {
  return {
    title: 'Case inválido (E2E #475)',
    slug: INVALID_CASE_SLUG,
    category: 'trabalhos',
    media: [{ type: 'text', text: `${INVALID_CASE_SENTINEL} `.repeat(400) }],
  };
}

/** O `db.json` do fixture com o case inválido no fim de `projects`. */
export function withInvalidCase(index) {
  const projects = Array.isArray(index.projects) ? index.projects : [];
  return {
    ...index,
    projects: [
      ...projects,
      {
        slug: INVALID_CASE_SLUG,
        category: 'trabalhos',
        path: INVALID_CASE_PATH,
        title: 'Case inválido (E2E #475)',
        updatedAt: index.generatedAt,
      },
    ],
  };
}
