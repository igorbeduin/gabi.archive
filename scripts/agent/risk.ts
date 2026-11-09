// Risco do diff da execução (#175, irmã da trama#139): baixo, médio ou alto, com o motivo por arquivo, as checagens
// obrigatórias e a profundidade do review de segurança.
//
//   npm run -s agent:risk                 # desde que a branch saiu da main (como num PR)
//   npm run -s agent:risk -- --base HEAD  # só o que ainda não foi commitado (lote local)
//
// Só leitura. Imprime JSON; erro (git, arquivo ilegível) → código de saída 1 e nada no stdout.
import { readChanges, readInvariantInputs, resolveBase } from './diff-source.ts';
import { classifyRisk } from './security.ts';

try {
  const base = resolveBase(process.argv);
  const { files } = readChanges(base);
  const risk = classifyRisk(files, readInvariantInputs(base));
  process.stdout.write(`${JSON.stringify(risk, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`agent:risk: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
