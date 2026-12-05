/**
 * Current-route matching for the flower NavDrawer.
 *
 * Nested paths inherit the parent drawer item (IA):
 * - `/archive` (lightbox stays on `/archive`) → Archive
 * - `/showcase/:slug` + category `branding` → Branding
 * - `/showcase/:slug` + category `trabalhos` → Trabalhos
 *
 * The drawer is `transition:persist`ed, so callers apply this both at SSR
 * and again on `astro:after-swap` and `astro:page-load` from `body[data-nav-current]` (#704).
 *
 * Hrefs here are locale-free (`/about`); `/en/about` maps to the same item
 * (#70). Each drawer link carries its real URL in `data-nav-link`.
 */
import { stripLocale } from './i18n';

/**
 * As seções do site, na ordem do menu. O `/` fica mesmo sem item no menu da flor desde a #707 (a
 * Home virou a casinha do canto, `HomeButton`): `resolveNavCurrent` devolve `/` na Home, que o
 * `Layout` espelha em `body[data-nav-current]`, e no drawer nenhum item tem esse href, então nada
 * fica marcado ali. O `sitemap.test.ts` também confere as páginas fixas do sitemap contra esta lista.
 */
export const NAV_DRAWER_HREFS = [
  '/',
  '/about',
  '/archive',
  '/colagens',
  '/branding',
  '/trabalhos',
  '/contato',
] as const;

export type NavDrawerHref = (typeof NAV_DRAWER_HREFS)[number];
export type NavSection = 'branding' | 'trabalhos';

export const NAV_CURRENT_CLASS = 'nav-drawer__link--current';

export function normalizePathname(pathname: string): string {
  const raw = pathname.split('?')[0]?.split('#')[0] ?? '/';
  if (raw.length > 1 && raw.endsWith('/')) {
    return raw.slice(0, -1);
  }
  return raw || '/';
}

export function isNavSection(value: string | null | undefined): value is NavSection {
  return value === 'branding' || value === 'trabalhos';
}

/**
 * Maps the current URL to the drawer href that should be disabled.
 * Empty string = no item is current (unknown route).
 */
export function resolveNavCurrent(pathname: string, section?: string | null): NavDrawerHref | '' {
  const path = normalizePathname(stripLocale(normalizePathname(pathname)));

  if (path === '/') {
    return '/';
  }

  if (path === '/showcase' || path.startsWith('/showcase/')) {
    return isNavSection(section) ? `/${section}` : '';
  }

  for (const href of NAV_DRAWER_HREFS) {
    if (href === '/') {
      continue;
    }
    if (path === href || path.startsWith(`${href}/`)) {
      return href;
    }
  }

  return '';
}

/**
 * Item atual vira `<span aria-current="page">`, sem `href`, e os demais voltam a
 * `<a href>` (#548). Um `<a>` sem `href` era o defeito `crawlable-anchors` do
 * Lighthouse; o `<span>` mantém o "você está aqui" sem ser link nem parar no Tab.
 * O nó é trocado (filhos movidos, atributos copiados) porque o drawer é
 * persistido: a tag acompanha a rota a cada `astro:after-swap` e `astro:page-load` (#704).
 */
export function applyDrawerCurrentState(root: ParentNode, currentHref: string): void {
  const items = root.querySelectorAll<HTMLElement>('[data-nav-href]');

  for (const el of items) {
    const href = el.dataset.navHref ?? '';
    const link = el.dataset.navLink ?? href;
    const isCurrent = href !== '' && href === currentHref;
    const item = retag(el, isCurrent ? 'span' : 'a');

    item.classList.toggle(NAV_CURRENT_CLASS, isCurrent);

    if (isCurrent) {
      item.removeAttribute('href');
      item.setAttribute('aria-current', 'page');
    } else {
      item.setAttribute('href', link);
      item.removeAttribute('aria-current');
    }
  }
}

/**
 * Troca a tag do item, levando atributos e filhos; devolve o próprio nó se já
 * for a tag certa. Handlers inline (`on*`) não são copiados: o drawer não os
 * usa, e copiar atributo de evento seria um caminho para executar código.
 */
function retag(el: HTMLElement, tag: 'a' | 'span'): HTMLElement {
  if (el.localName === tag) {
    return el;
  }
  const next = el.ownerDocument.createElement(tag);
  for (const { name, value } of Array.from(el.attributes)) {
    if (!/^on/i.test(name)) {
      next.setAttribute(name, value);
    }
  }
  next.append(...Array.from(el.childNodes));
  el.replaceWith(next);
  return next;
}
