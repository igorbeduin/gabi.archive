import { afterEach, describe, expect, it } from 'vitest';
import {
  applyDrawerCurrentState,
  NAV_CURRENT_CLASS,
  normalizePathname,
  resolveNavCurrent,
} from '../../src/lib/nav-current';

describe('normalizePathname', () => {
  it('strips trailing slash except for home', () => {
    expect(normalizePathname('/')).toBe('/');
    expect(normalizePathname('/about/')).toBe('/about');
    expect(normalizePathname('/showcase/langart/')).toBe('/showcase/langart');
  });

  it('drops query and hash', () => {
    expect(normalizePathname('/archive?item=1#lightbox')).toBe('/archive');
  });
});

describe('resolveNavCurrent', () => {
  it('maps each top-level route to itself, including Home', () => {
    expect(resolveNavCurrent('/')).toBe('/');
    expect(resolveNavCurrent('/about')).toBe('/about');
    expect(resolveNavCurrent('/archive')).toBe('/archive');
    expect(resolveNavCurrent('/colagens')).toBe('/colagens');
    expect(resolveNavCurrent('/branding')).toBe('/branding');
    expect(resolveNavCurrent('/trabalhos')).toBe('/trabalhos');
    expect(resolveNavCurrent('/contato')).toBe('/contato');
  });

  it('maps /en routes to the same locale-free item (#70)', () => {
    expect(resolveNavCurrent('/en')).toBe('/');
    expect(resolveNavCurrent('/en/')).toBe('/');
    expect(resolveNavCurrent('/en/archive')).toBe('/archive');
    expect(resolveNavCurrent('/en/showcase/langart', 'branding')).toBe('/branding');
  });

  it('treats nested paths as the parent drawer item', () => {
    expect(resolveNavCurrent('/about/bio')).toBe('/about');
    expect(resolveNavCurrent('/archive/anything')).toBe('/archive');
    expect(resolveNavCurrent('/branding/langart')).toBe('/branding');
    expect(resolveNavCurrent('/trabalhos/a-leste')).toBe('/trabalhos');
  });

  it('maps showcase slugs to Branding or Trabalhos from category', () => {
    expect(resolveNavCurrent('/showcase/langart', 'branding')).toBe('/branding');
    expect(resolveNavCurrent('/showcase/djs-gostosas', 'trabalhos')).toBe('/trabalhos');
    expect(resolveNavCurrent('/showcase/langart')).toBe('');
    expect(resolveNavCurrent('/showcase/langart', 'nope')).toBe('');
  });

  it('returns empty for unknown routes', () => {
    expect(resolveNavCurrent('/nope')).toBe('');
  });
});

describe('applyDrawerCurrentState', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  function mountDrawer() {
    const root = document.createElement('div');
    root.innerHTML = `
      <a class="nav-drawer__link" data-nav-href="/" href="/">Home</a>
      <a class="nav-drawer__link" data-nav-href="/about" href="/about">About</a>
      <a class="nav-drawer__link" data-nav-href="/archive" href="/archive">Archive</a>
    `;
    document.body.appendChild(root);
    return root;
  }

  it('strips href and marks the matching item as current', () => {
    const root = mountDrawer();
    applyDrawerCurrentState(root, '/about');

    const about = root.querySelector('[data-nav-href="/about"]') as HTMLElement;
    const home = root.querySelector('[data-nav-href="/"]') as HTMLElement;

    expect(about.classList.contains(NAV_CURRENT_CLASS)).toBe(true);
    expect(about.hasAttribute('href')).toBe(false);
    expect(about.getAttribute('aria-disabled')).toBe('true');
    expect(about.getAttribute('aria-current')).toBe('page');
    expect(about.getAttribute('tabindex')).toBe('-1');

    expect(home.classList.contains(NAV_CURRENT_CLASS)).toBe(false);
    expect(home.getAttribute('href')).toBe('/');
    expect(home.hasAttribute('aria-disabled')).toBe(false);
  });

  it('restores a previously current item after the route changes', () => {
    const root = mountDrawer();
    applyDrawerCurrentState(root, '/about');
    applyDrawerCurrentState(root, '/archive');

    const about = root.querySelector('[data-nav-href="/about"]') as HTMLElement;
    const archive = root.querySelector('[data-nav-href="/archive"]') as HTMLElement;

    expect(about.getAttribute('href')).toBe('/about');
    expect(about.classList.contains(NAV_CURRENT_CLASS)).toBe(false);
    expect(archive.hasAttribute('href')).toBe(false);
    expect(archive.classList.contains(NAV_CURRENT_CLASS)).toBe(true);
  });

  it('restores the localized URL from data-nav-link (#70)', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <a data-nav-href="/about" data-nav-link="/en/about">About</a>
      <a data-nav-href="/archive" data-nav-link="/en/archive" href="/en/archive">Archive</a>
    `;
    document.body.appendChild(root);
    applyDrawerCurrentState(root, '/archive');
    const about = root.querySelector('[data-nav-href="/about"]') as HTMLElement;
    expect(about.getAttribute('href')).toBe('/en/about');
  });
});
