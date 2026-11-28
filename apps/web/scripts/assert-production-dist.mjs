// Antes do `wrangler` do `upload:beta` e do `deploy:emergencia` (#193, #516): recusa um `dist` que
// não é o de produção, e um que anuncia uma origem recusada (beta, admin, host antigo; #653). A
// origem aceita sai no log, para o dono conferir no envio.
// Sem condição de "rodando como script": este arquivo é só o CLI, e a regra está em
// `production-dist.mjs` (uma condição pelo caminho falharia calada com espaço ou symlink).
//
//   node scripts/assert-production-dist.mjs [dist/server/wrangler.json]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { announcedOrigin, productionDistProblem } from './production-dist.mjs';

const path = process.argv[2] ?? 'dist/server/wrangler.json';
let config;
let problem;
try {
  config = JSON.parse(readFileSync(path, 'utf8'));
  problem = productionDistProblem(config);
} catch (error) {
  problem = `não li ${path}: ${error instanceof Error ? error.message : String(error)}`;
}
if (problem) {
  process.stderr.write(`Deploy recusado (#193): ${problem}\n`);
  process.exit(1);
}

// O `main` do `wrangler.json` gerado é o `entry.mjs`, ao lado dele.
const entry = join(dirname(path), config.main ?? 'entry.mjs');
let announced;
try {
  announced = announcedOrigin(readFileSync(entry, 'utf8'));
} catch (error) {
  announced = {
    problem: `não li ${entry}: ${error instanceof Error ? error.message : String(error)}`,
  };
}
if (announced.problem) {
  process.stderr.write(`Deploy recusado (#653): ${announced.problem}\n`);
  process.exit(1);
}
process.stdout.write(`Origem anunciada no dist (#653): ${announced.origin}\n`);
