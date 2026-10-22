import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

/**
 * O workflow que acorda o agente (#118) roda sem checkout (`permissions: {}`),
 * então a lógica vive no próprio YAML. Este teste lê o passo `Fire` e o executa
 * no bash com um `curl` falso, cobrindo quando dispara e o que manda.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const workflow = readFileSync(join(ROOT, '.github/workflows/agent-wake.yml'), 'utf8');

/** Bloco `run: |` do passo com `id: fire`, sem a indentação do YAML. */
function fireScript() {
  const lines = workflow.split('\n');
  const start = lines.findIndex((l) => l.trim() === 'id: fire');
  assert.ok(start >= 0, 'passo id: fire');
  const run = lines.findIndex((l, i) => i > start && l.trim() === 'run: |');
  const indent = lines[run + 1].match(/^ */)[0];
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && !line.startsWith(indent)) {
      break;
    }
    body.push(line.slice(indent.length));
  }
  return body.join('\n');
}

const dir = mkdtempSync(join(tmpdir(), 'agent-wake-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const script = join(dir, 'fire.sh');
writeFileSync(script, fireScript());
const curlLog = join(dir, 'curl.log');
writeFileSync(
  join(dir, 'curl'),
  `#!/usr/bin/env bash\nprintf '%s\\n' "$@" > "${curlLog}"\necho '{"ok":true}'\n`
);
chmodSync(join(dir, 'curl'), 0o755);

const SECRETS = { FIRE_URL: 'https://example.test/fire', FIRE_TOKEN: 'sk-test' };

function run({ action, label, labels = [], secrets = SECRETS }) {
  rmSync(curlLog, { force: true });
  const res = spawnSync('bash', [script], {
    encoding: 'utf8',
    env: {
      PATH: `${dir}:${process.env.PATH}`,
      ACTION: action,
      LABEL: label,
      ISSUE: '42',
      ISSUE_LABELS: JSON.stringify(labels),
      FIRE_URL: '',
      FIRE_TOKEN: '',
      ...secrets,
    },
  });
  const args = existsSync(curlLog) ? readFileSync(curlLog, 'utf8').trim().split('\n') : null;
  return { status: res.status, stdout: res.stdout, args };
}

describe('agent-wake.yml (#118)', () => {
  it('fires when ready-for-agent is applied, with the routine headers', () => {
    const { status, args } = run({ action: 'labeled', label: 'ready-for-agent' });
    assert.equal(status, 0);
    assert.ok(args, 'curl chamado');
    assert.deepEqual(args.slice(args.indexOf('-X'), args.indexOf('-X') + 3), [
      '-X',
      'POST',
      SECRETS.FIRE_URL,
    ]);
    for (const header of [
      'Authorization: Bearer sk-test',
      'anthropic-beta: experimental-cc-routine-2026-04-01',
      'anthropic-version: 2023-06-01',
      'Content-Type: application/json',
    ]) {
      assert.ok(args.includes(header), header);
    }
    assert.ok(args.includes('--fail-with-body'));
    assert.deepEqual(JSON.parse(args[args.indexOf('-d') + 1]), {
      text: 'issue #42 ficou pronta',
    });
  });

  for (const label of ['on-hold', 'needs-info', 'agent-blocked']) {
    it(`fires when ${label} leaves an issue that is ready-for-agent`, () => {
      const { status, args } = run({
        action: 'unlabeled',
        label,
        labels: ['ready-for-agent', 'P1'],
      });
      assert.equal(status, 0);
      assert.ok(args, 'curl chamado');
    });

    it(`does not fire when ${label} leaves an issue without ready-for-agent`, () => {
      const { status, args } = run({ action: 'unlabeled', label, labels: ['ready-for-human'] });
      assert.equal(status, 0);
      assert.equal(args, null);
    });
  }

  for (const [action, label] of [
    ['labeled', 'bug'],
    ['labeled', 'agent-wip'],
    ['unlabeled', 'ready-for-agent'],
    ['unlabeled', 'agent-wip'],
  ]) {
    it(`does not fire on ${action} ${label}`, () => {
      const { status, args } = run({ action, label, labels: ['ready-for-agent'] });
      assert.equal(status, 0);
      assert.equal(args, null);
    });
  }

  it('succeeds with a warning when the secrets are missing', () => {
    for (const secrets of [{}, { FIRE_URL: SECRETS.FIRE_URL }, { FIRE_TOKEN: 'sk-test' }]) {
      const { status, stdout, args } = run({
        action: 'labeled',
        label: 'ready-for-agent',
        secrets,
      });
      assert.equal(status, 0);
      assert.equal(args, null);
      assert.match(stdout, /^::warning::/m);
    }
  });

  it('filters at job level, so unrelated labels never cancel a pending fire', () => {
    const jobIf = workflow.match(/^ {4}if: >-\n((?: {6}.*\n)+)/m);
    assert.ok(jobIf, 'if: no job');
    const expr = jobIf[1].replace(/\s+/g, ' ');
    assert.ok(
      expr.includes(
        "(github.event.action == 'labeled' && github.event.label.name == 'ready-for-agent')"
      )
    );
    assert.ok(expr.includes("github.event.action == 'unlabeled'"));
    assert.ok(
      expr.includes(
        `contains(fromJSON('["on-hold","needs-info","agent-blocked"]'), github.event.label.name)`
      )
    );
    assert.ok(expr.includes("contains(github.event.issue.labels.*.name, 'ready-for-agent')"));
    assert.ok(workflow.indexOf('    if: >-') < workflow.indexOf('    concurrency:'));
  });

  it('needs no repo access and debounces per issue', () => {
    assert.match(workflow, /^permissions: \{\}$/m);
    assert.match(workflow, /types: \[labeled, unlabeled\]/);
    assert.match(workflow, /group: agent-wake-\$\{\{ github\.event\.issue\.number \}\}/);
    assert.match(workflow, /cancel-in-progress: true/);
    assert.doesNotMatch(workflow, /actions\/checkout/);
  });

  it('keeps URL and token out of the repo', () => {
    assert.match(workflow, /FIRE_URL: \$\{\{ secrets\.CLAUDE_AGENT_FIRE_URL \}\}/);
    assert.match(workflow, /FIRE_TOKEN: \$\{\{ secrets\.CLAUDE_AGENT_FIRE_TOKEN \}\}/);
    assert.doesNotMatch(workflow, /https?:\/\/(?!docs\.)\S*anthropic|sk-ant-/);
  });
});
