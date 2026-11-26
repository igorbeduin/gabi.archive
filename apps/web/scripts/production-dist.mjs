// O `dist` que o `upload:beta` e o `deploy:emergencia` aceitam (#193, #516): o build de produção,
// com o Worker `gabi-archive`.
// Um `dist` dos E2E (banco em `localhost`) ou de `npm run build` sai com `targetEnvironment` vazio
// e o nome `gabi-archive-local`. O CLI é `assert-production-dist.mjs`.

export const PRODUCTION_WORKER = 'gabi-archive';

/** O problema do `wrangler.json` gerado pelo build, ou `null` quando é o de produção. */
export function productionDistProblem(config) {
  if (config?.targetEnvironment !== 'production') {
    return `o dist não é o build de produção (targetEnvironment: ${config?.targetEnvironment ?? 'nenhum'}); rode \`npm run build:production\``;
  }
  if (config.name !== PRODUCTION_WORKER) {
    return `o Worker do dist é ${config.name}, não ${PRODUCTION_WORKER}`;
  }
  return null;
}
