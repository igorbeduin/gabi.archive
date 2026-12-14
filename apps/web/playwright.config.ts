import { execSync } from 'node:child_process';
import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';

/**
 * WebKit (and Mobile Safari) need host libraries such as `libavif16`.
 * Without them Playwright fails at `browserType.launch`. Detect and omit those
 * projects unless PLAYWRIGHT_WEBKIT=1 forces inclusion (CI with install-deps).
 */
function webkitHostReady(): boolean {
  if (process.env.PLAYWRIGHT_WEBKIT === '1') {
    return true;
  }
  if (process.env.PLAYWRIGHT_WEBKIT === '0') {
    return false;
  }
  try {
    const out = execSync('ldconfig -p', { encoding: 'utf8' });
    return out.includes('libavif.so.16');
  } catch {
    return false;
  }
}

const includeWebKit = webkitHostReady();
if (!includeWebKit) {
  console.warn(
    '[playwright] Skipping WebKit / Mobile Safari — host missing WebKit deps (e.g. libavif16). ' +
      'Install with `sudo npx playwright install-deps`, or force with PLAYWRIGHT_WEBKIT=1.'
  );
}

/**
 * A `/contato` com 1 a 10 links (#627): a spec troca os contatos do `site.json` no servidor do
 * fixture, que todos os projetos leem. Por isso ela é um projeto à parte, em série, e todos os outros
 * dependem dele: roda sozinho e antes, e nenhuma outra spec vê a troca. Dependência (e não "depois
 * de todos") porque o Playwright roda as dependências do projeto filtrado: o `--project=chromium`
 * do CI também roda as variantes. `--no-deps` pula.
 */
const CONTATO_VARIANTS = /contato-variants\.spec\.ts$/;

/**
 * Documento inválido em cada página pública (#742): a spec estraga um documento no servidor do
 * fixture, como a de cima troca os contatos. Também é um projeto à parte, em série, depois do
 * `contato-variants` (as duas trocas não podem se cruzar) e antes de todos os outros. Um vermelho
 * no `db-invalid-pages` (ou no `contato-variants`) pula todos os projetos de navegador.
 */
const DB_INVALID_PAGES = /db-invalid-pages\.spec\.ts$/;

/**
 * Cores do menu e das bandejas do `site.json` (#748): a spec liga as cores do teste no servidor do
 * fixture, como as de cima trocam os contatos e estragam um documento. Projeto à parte, em série,
 * depois do `db-invalid-pages` (as trocas não podem se cruzar) e antes de todos os outros.
 */
const SITE_COLORS = /site-colors\.spec\.ts$/;

/**
 * Brilhinhos do `site.json` (#770): a spec liga a configuração do teste (ou uma fora da regra) no
 * servidor do fixture. Projeto à parte, em série, depois do `site-colors`, sem movimento reduzido
 * (o rastro só existe com movimento).
 */
const SITE_SPARKLES = /site-sparkles\.spec\.ts$/;

/**
 * Cópias menores do Acervo e das colagens (#696): a spec põe as cópias nos dois manifestos servidos
 * pelo servidor do fixture. Projeto à parte, em série, depois do `site-sparkles`.
 */
const MEDIA_COPIES = /media-copies\.spec\.ts$/;

/**
 * Vídeo no Acervo (#814): a spec põe a primeira peça em vídeo no manifesto servido pelo servidor
 * do fixture (as outras specs do Acervo contam as `<img>`). Projeto à parte, em série, depois do
 * `media-copies`; a própria spec liga e desliga o movimento reduzido.
 */
const ARCHIVE_VIDEO = /archive-video\.spec\.ts$/;

/**
 * Acervo com a mídia real do R2 (#821): os `@r2-media` do Acervo baixam a mídia do bucket, e as chaves
 * do fixture do git não existem mais nele. A spec liga no servidor do fixture o `archive.manifest.json`
 * real do bucket. Projeto à parte, em série, que roda **depois** de todos os outros: é o `teardown` do
 * `archive-video`, de quem todos os projetos de navegador dependem. Assim a troca não cruza nenhuma
 * outra spec, e um R2 lento ou fora do ar deixa vermelho só este projeto, sem pular a suíte (ele é o
 * único da série que depende de rede). Roda só no Desktop Chrome, como os outros da série: o
 * `test:e2e:mobile` não mede o Acervo real no Pixel 5.
 */
const R2_ARCHIVE = /r2-archive-images\.spec\.ts$/;
const R2_ARCHIVE_PROJECT = 'r2-archive';

/**
 * `E2E_R2_MEDIA=0` tira os `@r2-media` de todos os projetos, em qualquer execução sem rede para o R2
 * (a nuvem do Claude Code, `docs/agents/cloud-e2e.md`, ou uma máquina offline): o `teardown` acima
 * roda até com um arquivo só. O `--grep-invert` da linha de comando não basta: o Playwright não
 * o aplica aos projetos de dependência e de `teardown`, e o `r2-archive` é um deles (#821). O filtro
 * da config vale para todos.
 */
const R2_MEDIA_OFF = process.env.E2E_R2_MEDIA === '0';

/**
 * Os projetos em série que trocam o fixture, na ordem; todos os outros dependem deles, menos o
 * `r2-archive`, que é o `teardown` do último.
 */
const FIXTURE_SWITCH_PROJECTS = [
  'contato-variants',
  'db-invalid-pages',
  'site-colors',
  'site-sparkles',
  'media-copies',
  'archive-video',
];

const projects: NonNullable<PlaywrightTestConfig['projects']> = [
  {
    name: 'contato-variants',
    testMatch: CONTATO_VARIANTS,
    fullyParallel: false,
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: 'db-invalid-pages',
    testMatch: DB_INVALID_PAGES,
    fullyParallel: false,
    dependencies: ['contato-variants'],
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: 'site-colors',
    testMatch: SITE_COLORS,
    fullyParallel: false,
    dependencies: ['db-invalid-pages'],
    use: { ...devices['Desktop Chrome'], contextOptions: { reducedMotion: 'reduce' } },
  },
  {
    name: 'site-sparkles',
    testMatch: SITE_SPARKLES,
    fullyParallel: false,
    dependencies: ['site-colors'],
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: 'media-copies',
    testMatch: MEDIA_COPIES,
    fullyParallel: false,
    dependencies: ['site-sparkles'],
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: 'archive-video',
    testMatch: ARCHIVE_VIDEO,
    fullyParallel: false,
    dependencies: ['media-copies'],
    teardown: R2_ARCHIVE_PROJECT,
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: R2_ARCHIVE_PROJECT,
    testMatch: R2_ARCHIVE,
    fullyParallel: false,
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: 'chromium',
    use: { ...devices['Desktop Chrome'] },
  },
  {
    name: 'firefox',
    use: { ...devices['Desktop Firefox'] },
  },
  {
    name: 'Mobile Chrome',
    use: { ...devices['Pixel 5'] },
  },
];

if (includeWebKit) {
  projects.push(
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'Mobile Safari',
      use: { ...devices['iPhone 12'] },
    }
  );
}

for (const project of projects) {
  if (![...FIXTURE_SWITCH_PROJECTS, R2_ARCHIVE_PROJECT].includes(project.name ?? '')) {
    project.testIgnore = [
      CONTATO_VARIANTS,
      DB_INVALID_PAGES,
      SITE_COLORS,
      SITE_SPARKLES,
      MEDIA_COPIES,
      ARCHIVE_VIDEO,
      R2_ARCHIVE,
    ];
    project.dependencies = FIXTURE_SWITCH_PROJECTS;
  }
}

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: 'http://localhost:4325',
    trace: 'on-first-retry',
    // Navegador em português: sem isto o `Accept-Language` en-US do Playwright
    // redireciona a primeira visita para `/en` (#70). `i18n.spec.ts` troca.
    locale: 'pt-BR',
  },
  projects,
  // O smoke `@r2-db` (lê o banco real do R2) só roda sob demanda, com E2E_R2_DB=1 (#191).
  grepInvert: process.env.E2E_R2_DB === '1' ? undefined : /@r2-db/,
  // Com `E2E_R2_MEDIA=0`, os `@r2-media` também saem, de todos os projetos (#821, `R2_MEDIA_OFF`).
  ...(R2_MEDIA_OFF && {
    grepInvert: [/@r2-media/, ...(process.env.E2E_R2_DB === '1' ? [] : [/@r2-db/])],
  }),
  // Sempre do zero (#425): com outro E2E no ar (outro worktree), reaproveitar o servidor mediria o
  // build do outro checkout em silêncio. Porta em uso = outra sessão rodando E2E.
  webServer: [
    {
      // O banco de fixture (mirror do git) que o build dos E2E lê em vez do R2 (#191).
      command: 'node tests/e2e/fixtures/catalog-server.mjs',
      url: 'http://localhost:4399/',
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      // Dentro de um agente de IA (`CLAUDECODE`, `AI_AGENT`…) o astro sobe em segundo plano e o
      // comando sai na hora, e o Playwright lê isso como servidor caído. Desde o astro 7.4, o
      // `--ignore-lock` força o primeiro plano (#501). No CI não muda nada.
      command: 'astro preview --port 4325 --ignore-lock',
      url: 'http://localhost:4325',
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // O mesmo `dist` com o RUM ligado e 100% de amostragem (#161, `rum.spec.ts`). O servidor
      // de cima fica sem `RUM_ENABLED`, como a produção até o dono ligar: o beacon não interfere
      // nas outras specs. `CLOUDFLARE_INCLUDE_PROCESS_ENV` passa estas variáveis ao Worker local, e
      // o `--ignore-lock` deixa o Astro subir um segundo preview do mesmo projeto. Cuidado: com
      // ele, o ambiente inteiro do Playwright vira variável deste Worker local (nada sai dele), e
      // um `apps/web/.dev.vars` local tem precedência e pode deixar o RUM desligado aqui.
      // `RUM_ALLOW_NO_LIMIT`: o E2E não tem o binding de limite, que em produção é obrigatório.
      command: 'astro preview --port 4327 --ignore-lock',
      url: 'http://localhost:4327',
      reuseExistingServer: false,
      timeout: 120_000,
      env: {
        CLOUDFLARE_INCLUDE_PROCESS_ENV: 'true',
        RUM_ENABLED: 'true',
        RUM_SAMPLE: '1',
        RUM_ALLOW_NO_LIMIT: 'true',
      },
    },
  ],
});
