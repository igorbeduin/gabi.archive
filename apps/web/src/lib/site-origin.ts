/**
 * A origem que o site anuncia (#653): o `site` do `astro.config.mjs`, e daí o `Astro.site` do
 * canonical, do `og:url`, da `og:image` do próprio site, dos `hreflang`, do JSON-LD, do
 * `/sitemap.xml` e do `Sitemap:` do `/robots.txt`.
 *
 * Embutida no build, e não do host da requisição: o beta e a produção são a mesma versão do Worker
 * (a promoção põe em 100% a versão que o beta serviu, ADR 018). Os dois anunciam a origem de
 * produção; o beta fica atrás do Access.
 *
 * Desde a migração para a conta da Gabi (#687, ADR 020), a origem é o domínio próprio
 * (`SITE_PRODUCTION_ORIGIN`), e o endereço antigo (`gabi-archive.beduinigor.workers.dev`, na
 * conta antiga) responde 301 para ela (#682). A variável `PUBLIC_CANONICAL_ORIGIN` é só para
 * builds pontuais e testes: o `/publicar-lote` a tira do ambiente (`env -u`), e pô-la num caminho
 * de deploy só faria o beta e a produção anunciarem origens diferentes.
 *
 * Sem dependências além do `production-base.ts` e do módulo dos valores da conta
 * (`packages/catalog/src/cloudflare-account.ts`, #680), e com extensão nos imports: a trava do `dist`
 * (`scripts/production-dist.mjs`) roda este arquivo direto no Node.
 */
import {
  ADMIN_PAGES_HOST,
  ADMIN_PRODUCTION_HOST,
  SITE_PREVIEW_HOST_SUFFIX,
  SITE_PRODUCTION_ORIGIN,
} from '../../../../packages/catalog/src/cloudflare-account.ts';
import { isLoopback } from './production-base.ts';

/** Nome da variável de build. Outro nome que o `PUBLIC_SITE_ORIGIN` do admin, que no beta é o beta. */
export const SITE_ORIGIN_VAR = 'PUBLIC_CANONICAL_ORIGIN';

/** A origem de produção: o domínio próprio (#687, ADR 020). Trocar de domínio é trocar este valor. */
export const DEFAULT_SITE_ORIGIN: string = SITE_PRODUCTION_ORIGIN;

/** Beta (`beta-…`) e URLs de versão (`<id>-…`) do Worker: atrás do Access sempre (invariante 2). */
const ACCESS_WORKER_SUFFIX = SITE_PREVIEW_HOST_SUFFIX;
/**
 * O admin: o domínio próprio dele e o host do Pages, com os previews (`beta.`, `<id>.`). Atrás do
 * Access sempre.
 */
const ADMIN_HOSTS = [ADMIN_PRODUCTION_HOST, ADMIN_PAGES_HOST];
/** O host antigo do `astro.config.mjs` (e os subdomínios dele), que não resolve (#653). */
const OLD_HOST = 'gabi.archive';

/** Um IP no lugar do domínio (o `URL` já normaliza IPv4 decimal e hexa; IPv6 vem entre colchetes). */
function isIpLiteral(hostname: string): boolean {
  return hostname.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
}

/**
 * O problema do host anunciado, ou `undefined`: nada atrás do Access, nada local, nada que não seja
 * um domínio público. A mensagem só repete a origem.
 */
function hostProblem(url: URL): string | undefined {
  const host = url.hostname;
  if (host.endsWith('.')) {
    return `${SITE_ORIGIN_VAR} não pode terminar em ponto: ${url.origin}`;
  }
  if (host === OLD_HOST || host.endsWith(`.${OLD_HOST}`)) {
    return `${SITE_ORIGIN_VAR} é o host antigo, que não resolve: ${url.origin}`;
  }
  if (host.endsWith(ACCESS_WORKER_SUFFIX)) {
    return `${SITE_ORIGIN_VAR} é o beta ou uma URL de versão, atrás do Access: ${url.origin}`;
  }
  if (ADMIN_HOSTS.some((admin) => host === admin || host.endsWith(`.${admin}`))) {
    return `${SITE_ORIGIN_VAR} é o admin, atrás do Access: ${url.origin}`;
  }
  if (isLoopback(host)) {
    return `${SITE_ORIGIN_VAR} aponta para a máquina local: ${url.origin}`;
  }
  if (isIpLiteral(host)) {
    return `${SITE_ORIGIN_VAR} é um endereço IP, não um domínio: ${url.origin}`;
  }
  if (!host.includes('.')) {
    return `${SITE_ORIGIN_VAR} precisa de um domínio com ponto: ${url.origin}`;
  }
  return undefined;
}

/**
 * O problema do valor, ou `undefined` quando ele serve. A mensagem nunca repete usuário, senha,
 * caminho, query ou fragmento, que não vão para o log do build: só a origem.
 */
export function siteOriginProblem(value: string): string | undefined {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return `${SITE_ORIGIN_VAR} não é uma URL absoluta (ex.: ${DEFAULT_SITE_ORIGIN})`;
  }
  if (url.protocol !== 'https:') {
    return `${SITE_ORIGIN_VAR} precisa ser https: ${url.origin}`;
  }
  if (url.username || url.password) {
    return `${SITE_ORIGIN_VAR} não pode ter usuário nem senha: ${url.origin}`;
  }
  // O `URL` já tira a porta padrão (`:443` vira vazio): sobra só porta fora do padrão.
  if (url.port !== '') {
    return `${SITE_ORIGIN_VAR} não pode ter porta fora do padrão: ${url.origin}`;
  }
  if (url.pathname !== '/' || url.search || url.hash) {
    return `${SITE_ORIGIN_VAR} é só a origem, sem caminho, query nem fragmento: ${url.origin}`;
  }
  return hostProblem(url);
}

/**
 * A origem anunciada, normalizada pelo `URL` (host em minúsculas, sem a barra final). Ausente ou
 * vazia, o padrão; inválida, lança, e o build (e o `astro dev`, e quem carrega a config) para.
 */
export function resolveSiteOrigin(env: Record<string, string | undefined>): string {
  const value = env[SITE_ORIGIN_VAR]?.trim();
  if (!value) {
    return DEFAULT_SITE_ORIGIN;
  }
  const problem = siteOriginProblem(value);
  if (problem) {
    throw new Error(`Origem do site recusada (#653): ${problem}`);
  }
  return new URL(value).origin;
}
