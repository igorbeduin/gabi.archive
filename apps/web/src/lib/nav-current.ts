/**
 * Current-route matching for the flower NavDrawer.
 *
 * Nested paths inherit the parent drawer item (IA):
 * - `/archive` (lightbox stays on `/archive`) → Archive
 * - `/showcase/:slug` + category `branding` → Branding
 * - `/showcase/:slug` + category `trabalhos` → Trabalhos
 *
 * The drawer is `transition:persist`ed, so callers apply this both at SSR
 * and again on `astro:page-load` from `body[data-nav-current]`.
 *
 * Hrefs here are locale-free (`/about`); `/en/about` maps to the same item
 * (#70). Each drawer link carries its real URL in `data-nav-link`.
 */
import { stripLocale } from './i18n';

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

/** Toggle href / aria / class so the current item is not a working link. */
export function applyDrawerCurrentState(root: ParentNode, currentHref: string): void {
  const links = root.querySelectorAll<HTMLElement>('[data-nav-href]');

  for (const el of links) {
    const href = el.dataset.navHref ?? '';
    const link = el.dataset.navLink ?? href;
    const isCurrent = href !== '' && href === currentHref;

    el.classList.toggle(NAV_CURRENT_CLASS, isCurrent);

    if (isCurrent) {
      el.removeAttribute('href');
      el.setAttribute('aria-disabled', 'true');
      el.setAttribute('aria-current', 'page');
      el.setAttribute('tabindex', '-1');
    } else {
      el.setAttribute('href', link);
      el.removeAttribute('aria-disabled');
      el.removeAttribute('aria-current');
      el.removeAttribute('tabindex');
    }
  }
}
