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
      <a class="nav-drawer__link" data-nav-href="/contato" href="/contato">Contato</a>
      <a class="nav-drawer__link" data-nav-href="/about" href="/about">About</a>
      <a class="nav-drawer__link" data-nav-href="/archive" href="/archive">Archive</a>
    `;
    document.body.appendChild(root);
    return root;
  }

  it('turns the matching item into a span with aria-current, not a link without href (#548)', () => {
    const root = mountDrawer();
    applyDrawerCurrentState(root, '/about');

    const about = root.querySelector('[data-nav-href="/about"]') as HTMLElement;
    const contato = root.querySelector('[data-nav-href="/contato"]') as HTMLElement;

    expect(about.localName).toBe('span');
    expect(about.classList.contains(NAV_CURRENT_CLASS)).toBe(true);
    expect(about.classList.contains('nav-drawer__link')).toBe(true);
    expect(about.hasAttribute('href')).toBe(false);
    expect(about.getAttribute('aria-current')).toBe('page');
    expect(about.hasAttribute('aria-disabled')).toBe(false);
    expect(about.hasAttribute('tabindex')).toBe(false);
    expect(about.textContent).toBe('About');

    expect(contato.localName).toBe('a');
    expect(contato.classList.contains(NAV_CURRENT_CLASS)).toBe(false);
    expect(contato.getAttribute('href')).toBe('/contato');
    expect(contato.hasAttribute('aria-current')).toBe(false);

    expect(root.querySelectorAll('a:not([href])')).toHaveLength(0);
  });

  it('restores a previously current item after the route changes', () => {
    const root = mountDrawer();
    applyDrawerCurrentState(root, '/about');
    applyDrawerCurrentState(root, '/archive');

    const about = root.querySelector('[data-nav-href="/about"]') as HTMLElement;
    const archive = root.querySelector('[data-nav-href="/archive"]') as HTMLElement;

    expect(about.localName).toBe('a');
    expect(about.getAttribute('href')).toBe('/about');
    expect(about.classList.contains(NAV_CURRENT_CLASS)).toBe(false);
    expect(archive.localName).toBe('span');
    expect(archive.hasAttribute('href')).toBe(false);
    expect(archive.classList.contains(NAV_CURRENT_CLASS)).toBe(true);
    expect(root.querySelectorAll('a:not([href])')).toHaveLength(0);
  });

  it('keeps the children, attributes and order when the tag changes', () => {
    const root = document.createElement('ul');
    root.innerHTML = `
      <li><a class="nav-drawer__link" data-nav-href="/contato" data-nav-link="/en/contato" lang="en" data-astro-cid-x="" href="/en/contato"><span class="halo-title">Contact</span></a></li>
      <li><a class="nav-drawer__link" data-nav-href="/about" data-nav-link="/en/about" href="/en/about">About</a></li>
    `;
    document.body.appendChild(root);
    const halo = root.querySelector('.halo-title');

    applyDrawerCurrentState(root, '/contato');
    const contato = root.querySelector('[data-nav-href="/contato"]') as HTMLElement;
    expect(contato.localName).toBe('span');
    expect(contato.querySelector('.halo-title')).toBe(halo);
    expect(contato.getAttribute('lang')).toBe('en');
    expect(contato.hasAttribute('data-astro-cid-x')).toBe(true);
    expect(contato.dataset.navLink).toBe('/en/contato');
    expect(root.firstElementChild?.firstElementChild).toBe(contato);

    applyDrawerCurrentState(root, '/about');
    const back = root.querySelector('[data-nav-href="/contato"]') as HTMLElement;
    expect(back.localName).toBe('a');
    expect(back.getAttribute('href')).toBe('/en/contato');
    expect(back.querySelector('.halo-title')).toBe(halo);
  });

  it('does not copy inline event handlers when the tag changes', () => {
    const root = document.createElement('div');
    root.innerHTML = `
      <a data-nav-href="/about" href="/about" onclick="alert(1)" ONMOUSEOVER="alert(2)" title="About">About</a>
    `;
    document.body.appendChild(root);

    applyDrawerCurrentState(root, '/about');
    const about = root.querySelector('[data-nav-href="/about"]') as HTMLElement;
    expect(about.localName).toBe('span');
    expect(about.getAttribute('title')).toBe('About');
    expect(about.getAttributeNames().filter((name) => /^on/i.test(name))).toEqual([]);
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
