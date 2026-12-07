// Checagens de segurança de toda execução (#175, irmã da trama#139), locais e sem serviço externo:
// segredos no diff, lockfile (pacote novo; script de instalação fora do `allowScripts` do
// `package.json` raiz, a allowlist fixada por versão que é a fonte da verdade, #759) e
// `npm audit --audit-level=high` contra o registro do npm (o mesmo host do `npm ci`).
//
//   npm run -s agent:checks                 # desde que a branch saiu da main (condição de merge)
//   npm run -s agent:checks -- --base HEAD  # só o que ainda não foi commitado (lote local)
//
// Imprime JSON com o resultado de cada checagem e sai com 1 se alguma falhou. Segredo achado
// sai só como arquivo, linha e tipo: o valor nunca é impresso. Sem resposta válida do
// `npm audit`, falha fechada. Avisos do audit só são aceitos pelas exceções com validade de
// `docs/security/audit-exceptions.json` (ADR 016, Atualização de 17/11/2026, #501).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { readAtBase, readChanges, resolveBase } from './diff-source.ts';
import {
  AUDIT_EXCEPTIONS,
  type AuditReport,
  auditExceptions,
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
      allowScripts?: Record<string, unknown>;
    };
    lockfile = checkLockfile(
      before ? JSON.parse(before) : null,
      JSON.parse(readFileSync('package-lock.json', 'utf8')),
      pkg.allowScripts ?? {}
    );
  }
  // Exceções por GHSA, com validade (#501): vencida ou inválida, o aviso volta a reprovar.
  const exceptions = auditExceptions(
    existsSync(AUDIT_EXCEPTIONS) ? JSON.parse(readFileSync(AUDIT_EXCEPTIONS, 'utf8')) : null,
    new Date().toISOString().slice(0, 10)
  );
  const npmAudit = evaluateAudit(
    audit(true),
    audit(false),
    undefined,
    undefined,
    new Set(exceptions.active)
  );
  const result = {
    ok: verdict({ secrets, lockfile, npmAudit }),
    base,
    secrets,
    lockfile,
    npmAudit,
    auditExceptions: exceptions,
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (lockfile && lockfile.unapprovedScripts.length + lockfile.invalidAllowScripts.length > 0) {
    process.stderr.write(
      'agent:checks: script de instalação fora do allowScripts do package.json raiz ' +
        '(nome@versão exata; aprovar ou subir versão é decisão do dono com review de segurança, ' +
        'ADR 016): veja lockfile.unapprovedScripts e lockfile.invalidAllowScripts\n'
    );
  }
  process.exit(result.ok ? 0 : 1);
} catch (error) {
  process.stderr.write(`agent:checks: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
}
