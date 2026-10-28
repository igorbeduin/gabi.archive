// Checagens de segurança de toda execução (#175, irmã da trama#139), locais e sem serviço externo:
// segredos no diff, lockfile (pacote novo; script de instalação fora do `allowScripts`) e
// `npm audit --audit-level=high` contra o registro do npm (o mesmo host do `npm ci`).
//
//   npm run -s agent:checks                 # desde que a branch saiu da main (condição de merge)
//   npm run -s agent:checks -- --base HEAD  # só o que ainda não foi commitado (lote local)
//
// Imprime JSON com o resultado de cada checagem e sai com 1 se alguma falhou. Segredo achado
// sai só como arquivo, linha e tipo: o valor nunca é impresso. Sem resposta válida do
// `npm audit`, falha fechada.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { readAtBase, readChanges, resolveBase } from './diff-source.ts';
import {
  type AuditReport,
  checkLockfile,
  evaluateAudit,
  isAuditReport,
  isManifest,
  scanSecrets,
  verdict,
} from './security.ts';

const REGISTRY = 'https://registry.npmjs.org/';

/** `npm audit --json` (sai com 1 quando há vulnerabilidade: o JSON vem no stdout mesmo assim). */
function audit(omitDev: boolean): AuditReport {
  const args = [
    'audit',
    '--json',
    '--audit-level=high',
    `--registry=${REGISTRY}`,
    ...(omitDev ? ['--omit=dev'] : []),
  ];
  let out: string;
  try {
    out = execFileSync('npm', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    out = String((error as { stdout?: unknown }).stdout ?? '');
  }
  let report: unknown;
  try {
    report = JSON.parse(out);
  } catch {
    report = null;
  }
  if (!isAuditReport(report)) {
    throw new Error('npm audit sem relatório válido (rede, registro ou formato): falha fechada');
  }
  return report;
}

try {
  const base = resolveBase(process.argv);
  const { files, diff } = readChanges(base);
  const changed = new Set(files.map((file) => file.path));
  const secrets = scanSecrets(diff);
  let lockfile: ReturnType<typeof checkLockfile> | null = null;
  // Monorepo: o package.json de qualquer workspace também muda o lockfile.
  if ([...changed].some(isManifest)) {
    const before = readAtBase(base, 'package-lock.json');
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      allowScripts?: Record<string, boolean>;
    };
    lockfile = checkLockfile(
      before ? JSON.parse(before) : null,
      JSON.parse(readFileSync('package-lock.json', 'utf8')),
      pkg.allowScripts ?? {}
    );
  }
  const npmAudit = evaluateAudit(audit(true), audit(false));
  const result = {
    ok: verdict({ secrets, lockfile, npmAudit }),
    base,
    secrets,
    lockfile,
    npmAudit,
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(result.ok ? 0 : 1);
} catch (error) {
  process.stderr.write(`agent:checks: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
