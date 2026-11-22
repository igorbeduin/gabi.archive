// Contatos do `site.json` com N links, só nos E2E do site (#627), servidos pelo `catalog-server.mjs`.
// Provam que a `/contato` muda com o banco sem rebuild: o mesmo `dist` lê o `site.json` a cada pedido
// (ADR 011) e mostra outra quantidade de links, em outras posições. Não entra no fixture do git.
//
// A troca vale para o servidor inteiro, então só a usa o projeto `contato-variants` do Playwright
// (`contato-variants.spec.ts`): ele roda sozinho, em série, antes de todos os outros projetos (que
// dependem dele), e volta ao fixture depois de cada teste. Nenhuma outra spec vê a troca.

/** Caminho do servidor do fixture: `?links=N` liga a troca; sem `links`, volta ao fixture. */
export const CONTACT_LINKS_PATH = '/__e2e/contact-links';

/** Menor e maior quantidade de links que a troca monta. */
export const MIN_CONTACT_LINKS = 1;
export const MAX_CONTACT_LINKS = 10;

/** Rótulo longo e realista de um site do admin (o campo não tem limite de tamanho). */
export const LONG_SITE_LABEL = 'Loja online da Gabi — S2 Studio';

/** Sites a mais, depois do site do fixture, a partir de 6 links. */
const EXTRA_SITES = [LONG_SITE_LABEL, 'Behance', 'Portfólio de ilustração', 'Newsletter', 'Vimeo'];

/**
 * O `contact` do fixture com `count` links, na ordem da `/contato` (#540):
 * 1 = Email; 2 = Instagram e Email (a página 16); 3 = + Instagram do estúdio (a produção);
 * 4 = + um site de rótulo longo; 5 = o fixture inteiro; acima disso, sites a mais antes do e-mail,
 * o primeiro deles com o rótulo longo.
 */
export function contactWithLinks(contact, count) {
  const [site] = contact.sites;
  const none = { ...contact, instagram: '', archiveInstagram: '', studioInstagram: '', sites: [] };
  if (count === 1) {
    return none;
  }
  if (count < 5) {
    return {
      ...none,
      instagram: contact.instagram,
      studioInstagram: count >= 3 ? contact.studioInstagram : '',
      sites: count >= 4 ? [{ label: LONG_SITE_LABEL, url: site.url }] : [],
    };
  }
  const extra = EXTRA_SITES.slice(0, count - 5).map((label, i) => ({
    label,
    url: `${site.url}_${i + 2}`,
  }));
  return { ...contact, sites: [site, ...extra] };
}
