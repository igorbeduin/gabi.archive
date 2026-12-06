// Documento inválido sob demanda (#742), servido pelo `catalog-server.mjs` só enquanto o projeto
// `db-invalid-pages` do `playwright.config.ts` (em série, antes dos outros) o liga. Prova que uma
// leitura que falha em qualquer página pública responde o 503 `no-store` do middleware (ADR 011), e
// não um 200 com o HTML cortado, inclusive quando a leitura era de um componente (o `Layout`, os
// `pages-content/*`) ou de uma página importada por outra (`pages/en/*`).

/** `GET` liga (`?document=site.json`) ou desliga (sem parâmetro) a troca. */
export const INVALID_DOCUMENT_PATH = '/__e2e/invalid-document';

/** Valor posto no campo inválido: não pode chegar à página. */
export const INVALID_DOCUMENT_SENTINEL = 'sentinela-742-vazamento';

/** Documento → campo trocado por um texto (o schema pede objeto ou lista ali). */
export const INVALID_DOCUMENT_FIELDS = {
  'site.json': 'about',
  'archive.manifest.json': 'items',
  'branding.manifest.json': 'items',
  'trabalhos.manifest.json': 'items',
  'colagens.manifest.json': 'items',
};

/** O documento do fixture com o campo do `INVALID_DOCUMENT_FIELDS` estragado. */
export function invalidDocument(documentPath, document) {
  return { ...document, [INVALID_DOCUMENT_FIELDS[documentPath]]: INVALID_DOCUMENT_SENTINEL };
}
