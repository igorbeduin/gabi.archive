/**
 * Ambiente do admin pelo host da página (#517, épico #511): o admin beta é o preview do Pages
 * (`beta.gabi-archive-admin.pages.dev`) e escreve no mesmo bucket da produção (decisão D2). O
 * mesmo build serve aos dois, então a detecção é em runtime, pelo host, nunca por variável de
 * build.
 */

import { ADMIN_PRODUCTION_HOST } from '../../../../packages/catalog/src/cloudflare-account.ts';

/** Host do admin de produção no Pages (valor em `packages/catalog/src/cloudflare-account.ts`, #680). */
export { ADMIN_PRODUCTION_HOST };

/** Texto do aviso do admin beta. */
export const BETA_ADMIN_NOTICE = 'Admin beta: as mudanças valem para o site oficial.';

/**
 * O host é um preview do projeto Pages do admin (`beta.…` ou qualquer `<id>.…`), e não o de
 * produção? Local, E2E e qualquer outro host: não. A URL de hash de um deployment de produção
 * (`<id>.gabi-archive-admin.pages.dev`) também mostra o aviso, de propósito: pelo host não dá para
 * separá-la de um preview, e o erro fica do lado seguro (aviso a mais, nunca beta sem aviso). A
 * frase continua verdadeira: todo admin escreve no mesmo bucket.
 */
export function isBetaAdminHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  return host !== ADMIN_PRODUCTION_HOST && host.endsWith(`.${ADMIN_PRODUCTION_HOST}`);
}

/** Mostra o aviso (`[data-beta-notice]`, renderizado escondido) quando o host é de beta. */
export function applyBetaNotice(root: ParentNode, hostname: string): void {
  const notice = root.querySelector<HTMLElement>('[data-beta-notice]');
  if (notice) {
    notice.hidden = !isBetaAdminHost(hostname);
  }
}
