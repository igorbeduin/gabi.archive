import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { growthRatio, LINEAR_RATIO_MAX } from '../test-support/linear-time.ts';

/**
 * #451: sem o binário no `node_modules`, `npx <nome>` baixa e executa do
 * registro qualquer pacote com aquele nome (o `biome@0.3.3`, duas vezes em
 * 13/11/2026). O `.npmrc` da raiz faz o `npx` recusar o download, e roteiros,
 * `AGENTS.md`, workflows e as docs que os roteiros mandam seguir só usam `npx` para
 * dependências locais ou com `--no-install`. `docs/specs/` e `docs/history/` são históricos e
 * ficam fora. Esta guarda é escrita; a barreira real é o `yes=false` do `.npmrc`.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const read = (path) => readFileSync(join(ROOT, path), 'utf8');

/** Dependências do próprio projeto que os roteiros e o CI chamam pelo `npx`. */
const LOCAL_TOOLS = new Set(['playwright', 'wrangler', 'astro']);
/**
 * Flags que reprovam a chamada, comparadas sem os hífens do começo, como o npm e o `npx-cli`
 * leem (`---yes` vale `--yes`): instalar sem perguntar (`y`), trocar o pacote executado (`p`),
 * rodar um comando qualquer (`c`), que o detector não lê, e fazer o npm deixar de ler o `.npmrc`
 * da raiz: `--prefix`/`-C` (o prefixo vem da CLI), `--no-workspaces`/`--workspaces=false` (dentro
 * de um workspace o npm para no `package.json` dele) e o modo global (`-g`, `--global`,
 * `--location`/`-L`), que ignora a config do projeto. `-w`/`--workspace` só escolhe o workspace e
 * não troca o `.npmrc`. A chave vazia é um hífen solto (`-`, `---`): o `npx-cli` engole a palavra
 * seguinte como valor dela, e o pacote passa a ser outro.
 */
const UNSAFE_KEYS = new Set(
  ['y', 'yes', 'p', 'package', 'c', 'call', 'C', 'prefix', 'no-workspaces', 'no-ws'].concat([
    'g',
    'global',
    'L',
    'location',
    '',
  ])
);
/** Shorthands de uma letra que reprovam também juntos num `-` só (`-gy` é `-g -y`). */
const UNSAFE_SHORT = /[ypcCgL]/;

/** A chave da flag sem os hífens do começo e sem o `=valor`, como o `npx-cli` a lê. */
const flagKey = (flag) => flag.replace(/^-+/, '').split('=')[0];
const unsafeFlag = (flag) => {
  if (flag === '--') {
    return false;
  }
  const key = flagKey(flag);
  if (UNSAFE_KEYS.has(key)) {
    return true;
  }
  if (key === 'workspaces' && flag.split('=')[1] === 'false') {
    return true;
  }
  return /^-[a-zA-Z]{2,}$/.test(flag) && UNSAFE_SHORT.test(key);
};

/**
 * Gerenciadores de pacote no lugar do nome (com ou sem `@versão`): `npx --no-install \⏎ npx
 * biome` esconderia o `npx` de dentro, que o regex não relê depois de consumi-lo como nome.
 */
const RUNNERS = new Set(['npx', 'npm', 'pnpm', 'yarn', 'bunx']);

/** Entre as palavras do comando: espaços, tabs, quebras e a continuação de linha com `\`. */
const SEP = String.raw`(?:\s|\\\r?\n)+`;
/**
 * Flags (`-y`, `---yes=true`) e os hífens soltos (`--`, `---`). Cada flag se lê de um jeito só:
 * com `--?[\w-]+` havia dois, e uma linha de flags sem `exec` levava tempo exponencial.
 */
const FLAGS = String.raw`((?:${SEP}(?:-+\w[\w-]*|-+(?![\w-]))(?:=\S+)?)*)`;
/**
 * `npx`, ou `npm exec`/`npm x` com flags do npm antes do `exec`, as flags da chamada e o nome
 * do pacote (talvez entre aspas). Sem nome (`npx <ferramenta>`, `npx -c "…"`) só as flags contam.
 */
const CALL = new RegExp(
  String.raw`\b(?:(npx)|npm${FLAGS}${SEP}(?:exec|x))\b${FLAGS}(?:${SEP}["']?([@\w][\w@./-]*))?`,
  'g'
);

/**
 * Atribuições de `npm_config_yes` (shell `=` ou YAML `:`) com valor que não é `false`: passam por
 * cima do `.npmrc`. A chave vale em qualquer caixa, como o npm lê o ambiente; o valor só vale
 * `false` assim, minúsculo, porque o npm lê qualquer outro texto (`FALSE`, `0`…) como `true`.
 * Menção sem atribuição (o `npm_config_yes` do ambiente) não conta.
 */
const ENV_YES = /\bnpm_config_yes[ \t]*[=:][ \t]*(["']?)([^\s"'`;]*)\1/gi;
const envYes = (text) =>
  [...text.matchAll(ENV_YES)].filter((m) => m[2] !== 'false').map(([a]) => a);

/** Começo da linha lógica que termina em `end`, pulando as continuações (`\` + LF ou CRLF). */
const lineStart = (text, end) => {
  let i = text.lastIndexOf('\n', end - 1);
  while (i > 0 && (text[i - 1] === '\\' || (text[i - 1] === '\r' && text[i - 2] === '\\'))) {
    i = text.lastIndexOf('\n', i - 1);
  }
  return i + 1;
};

/** Chamadas `npx` (ou `npm exec`/`npm x`) de `text` que podem baixar do registro. */
const unsafeNpx = (text) =>
  [...text.matchAll(CALL)]
    .filter(({ 1: npx, 2: npmFlags = '', 3: flags, 4: name, index }) => {
      const list = `${npmFlags} ${flags}`.split(/[\s\\]+/).filter(Boolean);
      if (list.some(unsafeFlag)) {
        return true;
      }
      if (envYes(text.slice(lineStart(text, index), index)).length > 0) {
        return true;
      }
      if (name !== undefined && RUNNERS.has(name.replace(/(?!^)@.*/, ''))) {
        return true;
      }
      // Só o `npx` converte `--no-install` em `yes=false` (com quantos hífens vier); depois de
      // `npm exec` ele não vale.
      const noInstall = npx !== undefined && list.some((f) => flagKey(f) === 'no-install');
      return name !== undefined && !noInstall && !LOCAL_TOOLS.has(name);
    })
    .map(([call]) => call.replace(new RegExp(SEP, 'g'), ' ').trim());

/** `<pasta>/*` relativo à raiz, filtrado pela extensão. */
const filesIn = (dir, ext) =>
  readdirSync(join(ROOT, dir))
    .filter((f) => ext.test(f))
    .map((f) => `${dir}/${f}`);

/**
 * Arquivos varridos: o `AGENTS.md`, os roteiros, os workflows e as docs que os roteiros mandam
 * seguir (`docs/agents/`, `docs/deploy/`). O `doc/performance/HOME-PERF.md` fica fora: o
 * `"command": ["npx", "-y", "chrome-devtools-mcp@latest"]` dele (linha ~178) é o array JSON da
 * config de um servidor MCP que uma pessoa cola no editor dela, não um passo de roteiro que o
 * agente executa.
 */
const scanned = () => [
  'AGENTS.md',
  ...filesIn('.claude/commands', /\.md$/),
  ...filesIn('.github/workflows', /\.ya?ml$/),
  ...filesIn('docs/agents', /\.md$/),
  ...filesIn('docs/deploy', /\.md$/),
];

describe('npx nunca baixa do registro (#451)', () => {
  it('o .npmrc da raiz tem yes=false, e nada depois o desfaz', () => {
    const values = read('.npmrc')
      .split('\n')
      .map((line) => line.trim().match(/^yes\s*=\s*(\S+)$/)?.[1])
      .filter(Boolean);
    assert.equal(values.at(-1), 'false', `.npmrc: yes=${values.at(-1)}`);
  });

  it('roteiros, AGENTS.md, workflows e docs dos roteiros só usam npx de dependência local ou com --no-install', () => {
    const files = scanned();
    assert.ok(files.includes('.claude/commands/work-next-issue.md'));
    assert.ok(files.includes('.github/workflows/ci.yml'));
    assert.ok(files.includes('docs/agents/cloud-e2e.md'));
    assert.ok(files.includes('docs/deploy/media-database.md'));
    const hits = files.flatMap((path) =>
      [...unsafeNpx(read(path)), ...envYes(read(path))].map((call) => `${path}: ${call}`)
    );
    assert.deepEqual(hits, []);
  });

  it('as dependências locais da exceção são mesmo do projeto', () => {
    const lock = JSON.parse(read('package-lock.json'));
    for (const tool of LOCAL_TOOLS) {
      assert.ok(lock.packages[`node_modules/${tool}`], `${tool} no package-lock.json`);
    }
  });

  it('a regra está escrita no AGENTS.md e nos dois roteiros', () => {
    for (const path of [
      'AGENTS.md',
      '.claude/commands/work-next-issue.md',
      '.claude/commands/work-next-issue-local.md',
    ]) {
      const text = read(path);
      assert.match(text, /#451/, path);
      assert.match(text, /nunca (?:por )?`npx <ferramenta>`/i, path);
      assert.match(text, /`\.\/node_modules\/\.bin\//, path);
    }
    assert.match(read('AGENTS.md'), /depois do `npm ci`/);
    assert.match(read('.claude/commands/work-next-issue.md'), /só depois do `npm ci`/);
  });

  it('o detector pega o nome solto e as flags que instalam; deixa passar o resto', () => {
    assert.deepEqual(unsafeNpx('rode `npx biome check .`'), ['npx biome']);
    assert.deepEqual(unsafeNpx('`npx @biomejs/biome check`'), ['npx @biomejs/biome']);
    assert.deepEqual(unsafeNpx('`npm exec prettier`'), ['npm exec prettier']);
    assert.deepEqual(unsafeNpx('`npx -y playwright test`'), ['npx -y playwright']);
    assert.deepEqual(unsafeNpx('`npx --yes=true astro`'), ['npx --yes=true astro']);
    assert.deepEqual(unsafeNpx('`npx --package=biome biome`'), ['npx --package=biome biome']);
    assert.deepEqual(unsafeNpx('`npx --no-install biome check`'), []);
    assert.deepEqual(unsafeNpx('run: npx playwright install --with-deps chromium'), []);
    assert.deepEqual(unsafeNpx('`npx astro dev stop` e `npx wrangler r2`'), []);
    assert.deepEqual(unsafeNpx('nunca `npx <ferramenta>`'), []);
  });

  // #489: formas que o detector da #451 deixava passar (todas as que reprovam voltavam `[]`
  // nele) e as vizinhas que continuam valendo, para a tolerância nova não reprovar demais.
  const hardened = [
    // -c/--call rodam um comando que o detector não lê, mesmo de dependência local.
    ['`npx -c "biome check ."`', ['npx -c "biome']],
    ['`npx --call "biome check ."`', ['npx --call "biome']],
    ["`npx -c 'playwright test'`", ["npx -c 'playwright"]],
    ['`npx -c "$CMD"`', ['npx -c']],
    // Flags do npm antes do exec, e o --yes ali também instala.
    ['`npm --yes exec playwright test`', ['npm --yes exec playwright']],
    ['`npm -y x astro`', ['npm -y x astro']],
    ['`npm --loglevel=warn exec prettier`', ['npm --loglevel=warn exec prettier']],
    // Espaço duplo entre as palavras.
    ['`npm  exec prettier`', ['npm exec prettier']],
    // Nome entre aspas.
    ['`npx "biome" check`', ['npx "biome']],
    ["`npm exec '@biomejs/biome'`", ["npm exec '@biomejs/biome"]],
    // Nome na linha seguinte a um `\`.
    ['npx \\\n  biome check .', ['npx biome']],
    ['npx --yes \\\n  playwright test', ['npx --yes playwright']],
    // --no-install só vale depois do npx; o npm exec não o converte em yes=false.
    ['`npm exec --no-install biome`', ['npm exec --no-install biome']],
    ['`npm --no-install exec biome`', ['npm --no-install exec biome']],
    // Um gerenciador de pacote no lugar do nome esconde a chamada de dentro.
    ['npx --no-install \\\n  npx biome check', ['npx --no-install npx']],
    ['npx --no-install \\\n  npm exec biome', ['npx --no-install npm']],
    ['`npx --no-install pnpm dlx biome`', ['npx --no-install pnpm']],
    // npm_config_yes na frente da chamada passa por cima do .npmrc, mesmo para dependência local.
    ['`npm_config_yes=true npx playwright test`', ['npx playwright']],
    ['`NPM_CONFIG_YES=1 npm exec astro`', ['npm exec astro']],
    ['`env npm_config_yes= npx --no-install wrangler`', ['npx --no-install wrangler']],
    ['npm_config_yes=true \\\n  npx playwright test', ['npx playwright']],
    // O `--` solto continua sendo lido como flag.
    ['`npm exec -- biome`', ['npm exec -- biome']],
    // O npm e o npx-cli tiram todos os hífens do começo: `---yes` é `--yes`, e o hífen solto
    // (`---`) engole a palavra seguinte como valor.
    ['`npx ---yes biome check .`', ['npx ---yes biome']],
    ['`npx ---x biome`', ['npx ---x biome']],
    ['`npx --- biome`', ['npx --- biome']],
    ['`npx - playwright test`', ['npx - playwright']],
    ['`npm exec ---x prettier`', ['npm exec ---x prettier']],
    ['`npx ---c "biome"`', ['npx ---c "biome']],
    ['`npx ---yes playwright`', ['npx ---yes playwright']],
    ['`npx ---package=biome playwright`', ['npx ---package=biome playwright']],
    ['`npx -gy playwright`', ['npx -gy playwright']],
    // Gerenciador de pacote com versão no lugar do nome.
    ['`npx --no-install npx@latest biome`', ['npx --no-install npx@latest']],
    ['`npx --no-install npm@10 exec biome`', ['npx --no-install npm@10']],
    // O npm lê qualquer valor que não seja `false` minúsculo como true.
    ['`npm_config_yes=FALSE npx playwright test`', ['npx playwright']],
    ['`NPM_CONFIG_YES=False npm exec astro`', ['npm exec astro']],
    // Continuação de linha com CRLF.
    ['npm_config_yes=true \\\r\n  npx playwright test', ['npx playwright']],
    // Flags que fazem o npm deixar de ler o .npmrc da raiz.
    ['`npx --prefix /tmp biome`', ['npx --prefix']],
    ['`npx --prefix=/tmp playwright test`', ['npx --prefix=/tmp playwright']],
    ['`npx -C /tmp biome`', ['npx -C']],
    ['`npx --no-workspaces playwright test`', ['npx --no-workspaces playwright']],
    ['`npm --workspaces=false exec playwright`', ['npm --workspaces=false exec playwright']],
    ['`npx -g playwright test`', ['npx -g playwright']],
    ['`npm --location=global exec playwright`', ['npm --location=global exec playwright']],
    // Continuam valendo.
    ['`npx ----no-install biome`', []],
    ['`npx -w=apps/web playwright test`', []],
    ['`npm_config_yes=false npx playwright test`', []],
    ['`npm_config_yes="false" npx --no-install biome`', []],
    ['npm_config_yes=true\n`npx playwright test`', []],
    ['`npm exec -- playwright test`', []],
    ['`npx --no-install "biome" check`', []],
    ['npx --no-install \\\n  biome check', []],
    ['npm  exec \\\n  playwright test', []],
    ['`npm --loglevel=warn exec "astro" dev`', []],
    ['o `npx` recusa; o cache `~/.npm/_npx`; o `npm_config_yes` do ambiente', []],
    ['`npm exec`/`npm x` e `npm run lint`', []],
  ];
  it('#489: uma linha com milhares de flags sem exec termina rápido (sem backtracking exponencial)', () => {
    const line = (flags) => `npm${' --flag-x=1'.repeat(flags)} run lint`;
    assert.deepEqual(unsafeNpx(line(2000)), []);
    // Razão entre tamanhos, não teto em ms: o teto reprovava com a máquina carregada (#746).
    const ratio = growthRatio((flags) => {
      const input = line(flags);
      return () => unsafeNpx(input);
    }, 200);
    assert.ok(ratio < LINEAR_RATIO_MAX, `razão ${ratio.toFixed(2)}`);
  });

  it('#489: milhares de chamadas num texto de ~100 KB terminam rápido (linha lógica linear)', () => {
    const text = (calls) => 'npx playwright test --x\n'.repeat(calls);
    assert.deepEqual(unsafeNpx(text(5000)), []);
    const ratio = growthRatio((calls) => {
      const input = text(calls);
      return () => unsafeNpx(input);
    }, 1000);
    assert.ok(ratio < LINEAR_RATIO_MAX, `razão ${ratio.toFixed(2)}`);
  });

  // #489: atribuições de npm_config_yes em qualquer ponto dos arquivos varridos, não só na linha
  // da chamada; a menção sem atribuição, que documenta o limite, não conta.
  const envCases = [
    ['export npm_config_yes=true', ['npm_config_yes=true']],
    ['env:\n  npm_config_yes: true\n', ['npm_config_yes: true']],
    ['env:\n  NPM_CONFIG_YES: "1"\n', ['NPM_CONFIG_YES: "1"']],
    ['`npm_config_yes=FALSE`', ['npm_config_yes=FALSE']],
    ['npm_config_yes=', ['npm_config_yes=']],
    ['export npm_config_yes=false', []],
    ["env:\n  NPM_CONFIG_YES: 'false'\n", []],
    ['o `npm_config_yes` do ambiente; fixar `npm_config_yes=false` no ambiente', []],
    ['não o contorne (`--yes`, `-y`, `npm_config_yes`).', []],
  ];
  for (const [text, expected] of envCases) {
    it(`#489 (env): ${JSON.stringify(text)} → ${JSON.stringify(expected)}`, () => {
      assert.deepEqual(envYes(text), expected);
    });
  }

  for (const [text, expected] of hardened) {
    it(`#489: ${JSON.stringify(text)} → ${JSON.stringify(expected)}`, () => {
      assert.deepEqual(unsafeNpx(text), expected);
    });
  }
});
