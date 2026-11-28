/**
 * PNG 1×1 dos testes dos CLIs do catálogo (ingest, mirror): a imagem de entrada que os comandos
 * codificam (#651). É a única cópia do base64 no pacote; `scripts/ci/tiny-png-fixture.test.mjs`
 * só aceita o PNG 1×1 neste arquivo e na fixture dos E2E do admin.
 */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);
