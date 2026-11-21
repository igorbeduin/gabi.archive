/**
 * Baseline reproduzível do Lighthouse / Core Web Vitals (M5-02, #551).
 *
 * Precisa do site num build servido localmente (`npm run build` + `astro preview`); sem servidor em
 * LIGHTHOUSE_URL, o script sobe o `npm run preview` e o derruba no fim. Mede celular e desktop, as
 * rotas de `lighthouse-report.mjs`, 3 execuções por rota (mediana), e grava na raiz do repo
 * `docs/performance/lighthouse-baseline.{json,md}`.
 *
 * Para reproduzir o baseline versionado (laboratório, sem o R2), como nas notas do markdown:
 *   node apps/web/tests/e2e/fixtures/catalog-server.mjs          # banco de fixture em :4399
 *   PUBLIC_MEDIA_MANIFEST_BASE=http://localhost:4399/catalogs npm run build:web
 *   (em apps/web) astro preview --port 4331 --ignore-lock
 *   LIGHTHOUSE_URL=http://localhost:4331 LIGHTHOUSE_BLOCK='*r2.dev*' \
 *     LIGHTHOUSE_COMMIT=$(git rev-parse --short HEAD) npm run audit:lighthouse -w @gabi/web
 *
 * Variáveis:
 *   LIGHTHOUSE_URL     base do site (padrão http://localhost:4321)
 *   LIGHTHOUSE_RUNS    execuções por rota (padrão 3)
 *   LIGHTHOUSE_BLOCK   padrões de URL bloqueados, separados por vírgula (ex.: `*r2.dev*`, para não
 *                      pedir a mídia do R2 numa medição de laboratório)
 *   LIGHTHOUSE_COMMIT  commit do build servido. Com servidor externo, sem ela o relatório grava o
 *                      commit como desconhecido (o HEAD deste checkout pode não ser o build servido)
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import {
  aggregateRuns,
  benchmarkWarning,
  FORM_FACTORS,
  median,
  preservedNotes,
  ROUTES,
  RUNS_PER_ROUTE,
  runDetails,
  safeBaseUrl,
  summarizeRun,
  toMarkdown,
} from './lighthouse-report.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(WEB_ROOT, '..', '..');
const OUT_DIR = path.join(REPO_ROOT, 'docs', 'performance');
const BASE_URL = process.env.LIGHTHOUSE_URL || 'http://localhost:4321';
const SAFE_BASE = safeBaseUrl(BASE_URL);
const RUNS = Number(process.env.LIGHTHOUSE_RUNS) || RUNS_PER_ROUTE;
const BLOCKED = (process.env.LIGHTHOUSE_BLOCK ?? '')
  .split(',')
  .map((p) => p.trim())
  .filter(Boolean);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(url, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url);
      if (res.ok || res.status < 500) {
        return true;
      }
    } catch {
      // tenta de novo
    }
    await sleep(500);
  }
  return false;
}

async function ensurePreview() {
  if (await waitForServer(BASE_URL, 4)) {
    return null;
  }

  console.log('Nenhum servidor em', SAFE_BASE, '— subindo `npm run preview`…');
  // `--ignore-lock` mantém o preview em primeiro plano sob um agente (#501), para dar para derrubar.
  const child = spawn('npm', ['run', 'preview', '--', '--ignore-lock'], {
    cwd: WEB_ROOT,
    stdio: 'ignore',
    detached: true,
  });
  child.unref();

  const ready = await waitForServer(BASE_URL);
  if (!ready) {
    stopPreview(child.pid);
    throw new Error(`O preview não respondeu em ${SAFE_BASE}. Rode antes \`npm run build\`.`);
  }
  return child.pid;
}

/** Derruba o grupo do preview que o script subiu (npm e astro juntos). */
function stopPreview(pid) {
  if (!pid) {
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    // já saiu
  }
}

function currentCommit() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO_ROOT })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

function lighthouseVersion() {
  try {
    return createRequire(import.meta.url)('lighthouse/package.json').version;
  } catch {
    return null;
  }
}

async function auditOnce(port, url, formFactor) {
  const flags = {
    port,
    output: 'json',
    logLevel: 'error',
    onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
    // Sem isto o Chrome pede `en-US` e a `/` redireciona para `/en` (#70).
    extraHeaders: { 'Accept-Language': 'pt-BR,pt;q=0.9' },
    blockedUrlPatterns: BLOCKED,
  };
  // Celular: a configuração padrão (moto g power, 4x de CPU, 4G lento simulado). Desktop: a
  // configuração de desktop do próprio Lighthouse, com a emulação e o throttling dele.
  const result = await lighthouse(url, flags, formFactor === 'desktop' ? desktopConfig : undefined);
  if (!result?.lhr) {
    throw new Error(`Lighthouse sem resultado para ${new URL(url).pathname} (${formFactor})`);
  }
  return result.lhr;
}

async function auditRoute(port, route, formFactor) {
  const url = new URL(route.path, BASE_URL).href;
  const runs = [];
  const lhrs = [];
  for (let i = 0; i < RUNS; i++) {
    const lhr = await auditOnce(port, url, formFactor);
    const run = summarizeRun(lhr, BASE_URL);
    if (run.finalUrl && run.finalUrl !== new URL(url).pathname) {
      console.warn(`  aviso: ${route.path} terminou em ${run.finalUrl}`);
    }
    console.log(
      `  ${formFactor} ${route.path} #${i + 1}: perf=${run.scores.performance} lcp=${Math.round(run.metrics.lcp ?? 0)} tbt=${Math.round(run.metrics.tbt ?? 0)} benchmarkIndex=${run.benchmarkIndex}`
    );
    runs.push(run);
    lhrs.push(lhr);
  }
  const aggregated = aggregateRuns(runs);
  return {
    route: route.path,
    name: route.name,
    formFactor,
    median: aggregated,
    runs,
    details: runDetails(lhrs[aggregated.representative], BASE_URL),
  };
}

async function readPrevious(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch {
    return '';
  }
}

function reportCommit(spawnedPreview) {
  if (process.env.LIGHTHOUSE_COMMIT) {
    return process.env.LIGHTHOUSE_COMMIT.trim();
  }
  if (spawnedPreview) {
    return currentCommit();
  }
  console.warn(
    `aviso: servidor externo em ${SAFE_BASE} sem LIGHTHOUSE_COMMIT; o commit fica desconhecido no relatório.`
  );
  return null;
}

async function measureAll() {
  const chrome = await chromeLauncher.launch({
    chromeFlags: ['--headless=new', '--no-sandbox'],
  });
  const results = [];
  try {
    for (const formFactor of FORM_FACTORS) {
      for (const route of ROUTES) {
        console.log('Medindo', formFactor, route.path);
        results.push(await auditRoute(chrome.port, route, formFactor));
      }
    }
  } finally {
    chrome.kill();
  }
  return results;
}

async function main() {
  const previewPid = await ensurePreview();
  let results;
  try {
    await fs.mkdir(OUT_DIR, { recursive: true });
    results = await measureAll();
  } finally {
    stopPreview(previewPid);
  }

  const indexes = results
    .flatMap((r) => r.runs.map((run) => run.benchmarkIndex))
    .filter((v) => typeof v === 'number');
  const report = {
    generatedAt: new Date().toISOString(),
    commit: reportCommit(Boolean(previewPid)),
    lighthouseVersion: lighthouseVersion(),
    baseUrl: SAFE_BASE,
    runsPerRoute: RUNS,
    blockedUrlPatterns: BLOCKED,
    benchmarkIndex: indexes.length
      ? { min: Math.min(...indexes), median: median(indexes), max: Math.max(...indexes) }
      : null,
    results,
  };

  const mdFile = path.join(OUT_DIR, 'lighthouse-baseline.md');
  const notes = preservedNotes(await readPrevious(mdFile));
  await fs.writeFile(
    path.join(OUT_DIR, 'lighthouse-baseline.json'),
    `${JSON.stringify(report, null, 2)}\n`,
    'utf8'
  );
  await fs.writeFile(mdFile, toMarkdown(report, notes), 'utf8');

  // O JSON sai do `JSON.stringify`; o Biome junta as listas curtas numa linha.
  console.log('\nBaseline gravado em docs/performance (rode `npm run lint:fix` antes do commit).');
  const warning = benchmarkWarning(report.benchmarkIndex?.min ?? null);
  if (warning) {
    console.warn(`\nAVISO: ${warning}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
