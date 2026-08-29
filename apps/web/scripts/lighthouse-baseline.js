/**
 * Reproducible Lighthouse / Core Web Vitals baseline (hub 7.18 / M5-02).
 *
 * Requires a built site served locally:
 *   npm run build && npm run preview
 * Then, in another terminal (or let this script spawn preview):
 *   npm run audit:lighthouse
 *
 * Writes JSON + a short markdown summary under docs/performance.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'doc', 'performance');
const BASE_URL = process.env.LIGHTHOUSE_URL || 'http://localhost:4321';

const ROUTES = [
  { path: '/', name: 'home' },
  { path: '/about', name: 'about' },
  { path: '/branding', name: 'branding' },
  { path: '/showcase/leticia-piercer', name: 'showcase' },
];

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
      // retry
    }
    await sleep(500);
  }
  return false;
}

async function ensurePreview() {
  if (await waitForServer(BASE_URL, 4)) {
    return null;
  }

  console.log('No server on', BASE_URL, '— starting `npm run preview`…');
  const child = spawn('npm', ['run', 'preview'], {
    cwd: REPO_ROOT,
    stdio: 'ignore',
    detached: true,
  });
  child.unref();

  const ready = await waitForServer(BASE_URL);
  if (!ready) {
    throw new Error(`Preview did not become ready at ${BASE_URL}. Run npm run build first.`);
  }
  return child.pid;
}

function scorePct(category) {
  if (!category || category.score == null) {
    return null;
  }
  return Math.round(category.score * 100);
}

function metric(audits, id) {
  const a = audits[id];
  if (!a) {
    return null;
  }
  return {
    display: a.displayValue ?? null,
    numeric: a.numericValue ?? null,
    score: a.score,
  };
}

async function auditRoute(chromeFlags, route) {
  const url = new URL(route.path, BASE_URL).href;
  const result = await lighthouse(url, {
    port: chromeFlags.port,
    output: 'json',
    logLevel: 'error',
    onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
    formFactor: 'desktop',
    screenEmulation: { disabled: true },
  });

  const lhr = result.lhr;
  return {
    route: route.path,
    name: route.name,
    fetchTime: lhr.fetchTime,
    categories: {
      performance: scorePct(lhr.categories.performance),
      accessibility: scorePct(lhr.categories.accessibility),
      bestPractices: scorePct(lhr.categories['best-practices']),
      seo: scorePct(lhr.categories.seo),
    },
    vitals: {
      LCP: metric(lhr.audits, 'largest-contentful-paint'),
      CLS: metric(lhr.audits, 'cumulative-layout-shift'),
      INP: metric(lhr.audits, 'interaction-to-next-paint'),
      TBT: metric(lhr.audits, 'total-blocking-time'),
      FCP: metric(lhr.audits, 'first-contentful-paint'),
    },
  };
}

function toMarkdown(rows, when) {
  const lines = [
    '# Lighthouse baseline',
    '',
    `Generated: ${when}`,
    '',
    `URL base: \`${BASE_URL}\` (desktop form factor).`,
    '',
    'Targets from M5-02: Performance ≥ 90, LCP < 2.5s, CLS < 0.1, INP < 200ms.',
    '',
    '| Route | Perf | a11y | BP | SEO | LCP | CLS | INP |',
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ];

  for (const row of rows) {
    lines.push(
      `| \`${row.route}\` | ${row.categories.performance} | ${row.categories.accessibility} | ${row.categories.bestPractices} | ${row.categories.seo} | ${row.vitals.LCP?.display ?? '—'} | ${row.vitals.CLS?.display ?? '—'} | ${row.vitals.INP?.display ?? '—'} |`
    );
  }

  lines.push(
    '',
    'Raw JSON: `docs/performance/lighthouse-baseline.json`.',
    '',
    'Re-run: `npm run build && npm run audit:lighthouse`.',
    ''
  );
  return lines.join('\n');
}

async function main() {
  await ensurePreview();
  await fs.mkdir(OUT_DIR, { recursive: true });

  const chrome = await chromeLauncher.launch({
    chromeFlags: ['--headless', '--no-sandbox', '--disable-gpu'],
  });

  const rows = [];
  try {
    for (const route of ROUTES) {
      console.log('Auditing', route.path);
      rows.push(await auditRoute(chrome, route));
    }
  } finally {
    chrome.kill();
  }

  const when = new Date().toISOString();
  const payload = { generatedAt: when, baseUrl: BASE_URL, formFactor: 'desktop', routes: rows };

  await fs.writeFile(
    path.join(OUT_DIR, 'lighthouse-baseline.json'),
    `${JSON.stringify(payload, null, 2)}\n`,
    'utf8'
  );
  await fs.writeFile(path.join(OUT_DIR, 'lighthouse-baseline.md'), toMarkdown(rows, when), 'utf8');

  console.log('\nBaseline written to docs/performance');
  for (const row of rows) {
    console.log(
      `${row.route}  perf=${row.categories.performance}  a11y=${row.categories.accessibility}  LCP=${row.vitals.LCP?.display}  CLS=${row.vitals.CLS?.display}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
