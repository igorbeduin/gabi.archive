// Antes do `wrangler` do `upload:beta` e do `deploy:emergencia` (#193, #516): recusa um `dist` que
// não é o de produção.
// Sem condição de "rodando como script": este arquivo é só o CLI, e a regra está em
// `production-dist.mjs` (uma condição pelo caminho falharia calada com espaço ou symlink).
//
//   node scripts/assert-production-dist.mjs [dist/server/wrangler.json]
import { readFileSync } from 'node:fs';
import { productionDistProblem } from './production-dist.mjs';

const path = process.argv[2] ?? 'dist/server/wrangler.json';
let problem;
try {
  problem = productionDistProblem(JSON.parse(readFileSync(path, 'utf8')));
} catch (error) {
  problem = `não li ${path}: ${error instanceof Error ? error.message : String(error)}`;
}
if (problem) {
  process.stderr.write(`Deploy recusado (#193): ${problem}\n`);
  process.exit(1);
}
