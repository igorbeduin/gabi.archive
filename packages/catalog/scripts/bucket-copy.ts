#!/usr/bin/env node
/**
 * Cópia verificada do bucket de mídia para a conta da Gabi (#681, épico #676). Lógica e garantias
 * em `scripts/lib/bucket-copy.ts`; roteiro em `docs/deploy/bucket-copy.md`.
 *
 * Só o dono roda, no terminal dele, com um token por conta (nunca o `CLOUDFLARE_API_TOKEN`):
 *
 *   R2_SRC_ACCOUNT_ID, R2_SRC_BUCKET, R2_SRC_TOKEN   origem (token só de leitura)
 *   R2_DST_ACCOUNT_ID, R2_DST_BUCKET, R2_DST_TOKEN   destino
 *
 * Usage:
 *   npm run db:bucket-copy -- backup [--out=<pasta>]
 *   npm run db:bucket-copy -- copy --from=<pasta> [--push --to=<conta>/<bucket>] [--allow-overwrite-newer]
 *   npm run db:bucket-copy -- verify --from=<pasta> [--public-base=<url>] [--public-origin=<url>]
 *
 * `copy` sem `--push` só mostra o plano (invariante 3). Com `--push`, que exige `--to` igual ao
 * destino do ambiente, grava o que falta ou mudou e em seguida roda o `verify`. Recusa regravar
 * objeto que o destino gravou depois do backup (edição no painel novo), salvo com
 * `--allow-overwrite-newer`. Nada é apagado, em nenhum dos dois lados.
 */
import { realpathSync } from 'node:fs';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  backupBucket,
  copyToDestination,
  formatVerifyReport,
  loadBackup,
  verifyDestination,
} from './lib/bucket-copy.ts';
import type { R2Endpoint } from './lib/r2-objects.ts';

const PACKAGE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = realPathOf(path.resolve(PACKAGE_DIR, '..', '..'));
/** Fora do git (`.gitignore`): o backup tem a mídia inteira do bucket. */
const BACKUP_ROOT = path.join(PACKAGE_DIR, '.bucket-backup');

function flag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  return argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
}

function endpointFromEnv(side: 'SRC' | 'DST'): R2Endpoint {
  const read = (name: string) => process.env[`R2_${side}_${name}`]?.trim() ?? '';
  const endpoint = { accountId: read('ACCOUNT_ID'), bucket: read('BUCKET'), token: read('TOKEN') };
  const missing = Object.entries({
    ACCOUNT_ID: endpoint.accountId,
    BUCKET: endpoint.bucket,
    TOKEN: endpoint.token,
  })
    .filter(([, value]) => value === '')
    .map(([name]) => `R2_${side}_${name}`);
  if (missing.length > 0) {
    throw new Error(`faltam no ambiente: ${missing.join(', ')}`);
  }
  // Espaço ou caractere de controle no meio (um colar quebrado) faria o fetch recusar o cabeçalho
  // com o valor dele na mensagem de erro, o token no terminal (#828). A mensagem não ecoa o valor.
  const unsafe = [...endpoint.token].some((char) => {
    const code = char.charCodeAt(0);
    return code <= 0x20 || code === 0x7f;
  });
  if (unsafe) {
    throw new Error(`R2_${side}_TOKEN tem espaço ou caractere de controle: cole o token de novo`);
  }
  return endpoint;
}

function hasEndpoint(side: 'SRC' | 'DST'): boolean {
  return ['ACCOUNT_ID', 'BUCKET', 'TOKEN'].every((name) =>
    process.env[`R2_${side}_${name}`]?.trim()
  );
}

function stamp(): string {
  return new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z');
}

async function assertEmptyDir(dir: string): Promise<void> {
  const entries = await readdir(dir).catch(() => []);
  if (entries.length > 0) {
    throw new Error(`a pasta do backup já tem arquivos: ${dir}`);
  }
}

/** O caminho real (links simbólicos resolvidos) do ancestral mais próximo que existe. */
function realPathOf(target: string): string {
  let existing = target;
  const rest: string[] = [];
  while (true) {
    try {
      return path.join(realpathSync(existing), ...rest);
    } catch {
      const parent = path.dirname(existing);
      if (parent === existing) {
        return target;
      }
      rest.unshift(path.basename(existing));
      existing = parent;
    }
  }
}

/**
 * O backup tem a mídia inteira: dentro do repositório, só na pasta ignorada pelo git, para um
 * `git add -A` nunca o levar a um commit.
 */
function assertBackupOutside(requested: string): void {
  const out = realPathOf(requested);
  const inside = (dir: string) => out === dir || out.startsWith(dir + path.sep);
  if (inside(REPO_ROOT) && !inside(realPathOf(BACKUP_ROOT))) {
    throw new Error(`backup dentro do repositório só em ${BACKUP_ROOT} (fora do git): ${out}`);
  }
}

/** Com `--push`, o destino é dito duas vezes: no ambiente e no `--to`, que têm de bater. */
function assertPushTarget(argv: string[], destination: R2Endpoint): void {
  const expected = `${destination.accountId}/${destination.bucket}`;
  const to = flag(argv, 'to');
  if (to !== expected) {
    throw new Error(
      `com --push, confirme o destino: --to=${expected} (veio ${to === undefined ? 'nada' : JSON.stringify(to)})`
    );
  }
}

function requireFrom(argv: string[]): string {
  const from = flag(argv, 'from');
  if (!from) {
    throw new Error('diga qual backup usar: --from=<pasta do backup>');
  }
  return path.resolve(from);
}

async function runVerify(
  backupDir: string,
  argv: string[],
  destination: R2Endpoint
): Promise<boolean> {
  const manifest = await loadBackup(backupDir);
  const report = await verifyDestination(manifest, destination, {
    source: hasEndpoint('SRC') ? endpointFromEnv('SRC') : undefined,
    publicBase: flag(argv, 'public-base'),
    publicOrigin: flag(argv, 'public-origin'),
    log: console.log,
  });
  const file = path.join(backupDir, `verify-${stamp()}.json`);
  await writeFile(file, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n${formatVerifyReport(report)}\n\nRelatório: ${file}`);
  if (report.sourceDrift === null) {
    console.log('(Sem R2_SRC_*: a origem não foi comparada com o backup.)');
  }
  return report.ok;
}

async function runBackup(argv: string[]): Promise<number> {
  const source = endpointFromEnv('SRC');
  const out = path.resolve(
    flag(argv, 'out') ?? path.join(BACKUP_ROOT, `${source.bucket}-${stamp()}`)
  );
  assertBackupOutside(out);
  await assertEmptyDir(out);
  await mkdir(out, { recursive: true });
  const manifest = await backupBucket(source, out, console.log);
  console.log(
    `\nBackup completo: ${manifest.objectCount} objetos, ${manifest.totalBytes} bytes em ${out}`
  );
  console.log(`Confira sem este código: (cd "${out}" && sha256sum -c --quiet SHA256SUMS)`);
  return 0;
}

async function runCopy(argv: string[]): Promise<number> {
  const backupDir = requireFrom(argv);
  const push = argv.includes('--push');
  const destination = endpointFromEnv('DST');
  if (push) {
    assertPushTarget(argv, destination);
  }
  const manifest = await loadBackup(backupDir);
  console.log(
    `Backup conferido: ${manifest.objectCount} objetos de ${manifest.source.bucket} (conta ${manifest.source.accountId}).`
  );
  const { plan, written } = await copyToDestination(backupDir, manifest, destination, {
    push,
    overwriteNewer: argv.includes('--allow-overwrite-newer'),
    log: console.log,
  });
  console.log(
    [
      `Destino: ${destination.bucket} (conta ${destination.accountId})`,
      `Faltam: ${plan.missing.length}`,
      `Mudaram: ${plan.changed.length}`,
      `Iguais: ${plan.equal.length}`,
      `Sobram no destino (não apagados): ${plan.extra.length}`,
      ...plan.changed
        .slice(0, 20)
        .map((item) => `  mudou ${JSON.stringify(item.key)}: ${item.reasons.join('; ')}`),
      ...plan.extra.slice(0, 20).map((key) => `  sobra ${JSON.stringify(key)}`),
    ].join('\n')
  );
  if (!push) {
    console.log('\nSimulação: nada foi gravado. Para gravar, rode de novo com --push.');
    return 0;
  }
  console.log(`\nGravados: ${written.length}. Conferindo o destino…`);
  return (await runVerify(backupDir, argv, destination)) ? 0 : 1;
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  const command = argv[0];
  if (command === 'backup') {
    return runBackup(argv);
  }
  if (command === 'copy') {
    return runCopy(argv);
  }
  if (command === 'verify') {
    const backupDir = requireFrom(argv);
    return (await runVerify(backupDir, argv, endpointFromEnv('DST'))) ? 0 : 1;
  }

  console.error(
    'Usage: npm run db:bucket-copy -- backup|copy|verify (ver docs/deploy/bucket-copy.md)'
  );
  return 2;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`Erro: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
);
