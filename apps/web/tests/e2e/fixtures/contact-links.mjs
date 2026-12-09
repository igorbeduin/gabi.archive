// Contatos do `site.json` com N links, só nos E2E do site (#627), servidos pelo `catalog-server.mjs`.
// Provam que a `/contato` muda com o banco sem rebuild: o mesmo `dist` lê o `site.json` a cada pedido
// (ADR 011) e mostra outra quantidade de links, em outras posições. Não entra no fixture do git.
//
// A troca vale para o servidor inteiro, então só a usa o projeto `contato-variants` do Playwright
// (`contato-variants.spec.ts`): ele roda sozinho, em série, antes de todos os outros projetos (que
// dependem dele), e volta ao fixture depois de cada teste. Nenhuma outra spec vê a troca.

/**
 * Caminho do servidor do fixture: `?links=N` liga a troca; sem `links`, volta ao fixture. Com
 * `&siteLabel=…`, os N links são sites com esse rótulo e o e-mail (`contactWithSiteLabels`), mais os
 * Instagrams de `&instagrams=instagram,archiveInstagram…`, se houver. Com `&labels=1`, os links levam
 * os rótulos de `CONTACT_LABELS` (#714); com `siteLabel` e `&labels=1`, o e-mail e os Instagrams
 * levam o próprio `siteLabel` como rótulo. Com `&email=…`, o endereço do e-mail é outro (#776).
 */
export const CONTACT_LINKS_PATH = '/__e2e/contact-links';

/** Menor e maior quantidade de links que a troca monta. */
export const MIN_CONTACT_LINKS = 1;
export const MAX_CONTACT_LINKS = 10;

/**
 * Rótulo longo e realista de um site do admin, acima do limite que o admin impõe hoje (#630): o
 * `site.json` de antes do limite ainda pode tê-lo, e o site não o corta.
 */
export const LONG_SITE_LABEL = 'Loja online da Gabi — S2 Studio';

/**
 * Rótulos do admin para os Instagrams e o e-mail (#714), que a troca põe no `contact` com
 * `&labels=1`: só PT (o EN cai no PT), PT e EN, vazio nos dois idiomas (o padrão) e só EN, com
 * marcação que a página tem de mostrar como texto.
 */
export const CONTACT_LABELS = {
  instagramLabel: { pt: '@s2gabi' },
  archiveInstagramLabel: { pt: '', en: '' },
  studioInstagramLabel: { pt: 'Estúdio', en: 'Studio' },
  emailLabel: { pt: '', en: '<i>Mail' },
};

/** Os campos de Instagram do `contact`, na ordem da `/contato` (#540). */
export const INSTAGRAM_FIELDS = ['instagram', 'archiveInstagram', 'studioInstagram'];

/**
 * Formato do e-mail que a troca aceita no `&email=` (#776): o mesmo `CONTACT_EMAIL_PATTERN` de
 * `packages/catalog/src/db-schemas.ts`, repetido porque o servidor do fixture roda em Node puro, sem
 * TypeScript.
 */
export const CONTACT_EMAIL_PATTERN = /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** Maior rótulo que a troca aceita no `siteLabel`. */
export const MAX_SITE_LABEL_LENGTH = 200;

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

/**
 * O `contact` do fixture com `count` links em que todo rótulo de site é `label` (#630): os
 * Instagrams de `instagrams` (campos de `INSTAGRAM_FIELDS`, com os links do fixture), os sites que
 * faltam para `count` com esse rótulo e o e-mail. Sem Instagram, os sites ocupam todas as posições
 * antes do e-mail, inclusive as que a diagonal encurta, que são o pior caso de um rótulo do admin;
 * com Instagrams, os rótulos fixos deles caem nas primeiras posições. Com `labeled` (#714), o
 * e-mail e cada Instagram preenchido levam o mesmo `label` como rótulo do admin, em vez do padrão:
 * todas as posições, inclusive a do e-mail (a última), com o rótulo no limite.
 */
export function contactWithSiteLabels(contact, count, label, instagrams = [], labeled = false) {
  const [site] = contact.sites;
  const filled = Object.fromEntries(
    INSTAGRAM_FIELDS.map((field) => [field, instagrams.includes(field) ? contact[field] : ''])
  );
  const labels = labeled
    ? Object.fromEntries(
        ['email', ...instagrams].map((field) => [`${field}Label`, { pt: label, en: label }])
      )
    : {};
  return {
    ...contact,
    ...filled,
    ...labels,
    sites: Array.from({ length: count - 1 - instagrams.length }, (_, i) => ({
      label,
      url: `${site.url}_${i + 1}`,
    })),
  };
}
