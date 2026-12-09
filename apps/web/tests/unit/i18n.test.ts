import { describe, expect, it } from 'vitest';
import { growthRatio, LINEAR_RATIO_MAX } from '../../../../scripts/test-support/linear-time.ts';
import { homeNavItems } from '../../src/lib/home-nav';
import {
  englishLangIn,
  htmlLangOf,
  isHomePath,
  localeFromPath,
  localeRedirect,
  localizePath,
  navLangOf,
  ogLocaleOf,
  otherLocale,
  preferredLocale,
  stripLocale,
  UI,
} from '../../src/lib/i18n';

describe('locale paths', () => {
  it('reads the locale from the URL prefix', () => {
    expect(localeFromPath('/')).toBe('pt');
    expect(localeFromPath('/about')).toBe('pt');
    expect(localeFromPath('/en')).toBe('en');
    expect(localeFromPath('/en/')).toBe('en');
    expect(localeFromPath('/en/showcase/langart')).toBe('en');
    // Not a prefix: a PT slug that starts with "en".
    expect(localeFromPath('/entrevista')).toBe('pt');
  });

  it('strips and adds the prefix keeping the slug', () => {
    expect(stripLocale('/en')).toBe('/');
    expect(stripLocale('/en/archive')).toBe('/archive');
    expect(stripLocale('/archive')).toBe('/archive');
    expect(localizePath('/', 'en')).toBe('/en');
    expect(localizePath('/showcase/langart', 'en')).toBe('/en/showcase/langart');
    expect(localizePath('/en/about', 'pt')).toBe('/about');
    expect(localizePath('/en/about', 'en')).toBe('/en/about');
    expect(localizePath('/en', 'pt')).toBe('/');
  });

  it('junta as barras repetidas do começo: o caminho nunca vira outro host (#558)', () => {
    expect(stripLocale('//evil.com')).toBe('/evil.com');
    expect(stripLocale('/en//evil.com')).toBe('/evil.com');
    expect(stripLocale('/en////evil.com/x')).toBe('/evil.com/x');
    expect(stripLocale('/en//')).toBe('/');
    expect(stripLocale('//')).toBe('/');
    expect(stripLocale('')).toBe('/');
    // Só as do começo: o resto do caminho fica como veio.
    expect(stripLocale('/en/a//b/')).toBe('/a//b/');
    expect(localizePath('/en//evil.com', 'pt')).toBe('/evil.com');
    expect(localizePath('/en//evil.com', 'en')).toBe('/en/evil.com');
    expect(localizePath('//evil.com', 'pt')).toBe('/evil.com');
    expect(localizePath('//evil.com', 'en')).toBe('/en/evil.com');
    expect(localizePath('/en//', 'en')).toBe('/en');
  });

  it('o link de qualquer idioma fica na origem da página (#558)', () => {
    const origin = 'https://site.test';
    for (const path of [
      '//evil.com',
      '/en//evil.com',
      '/en///evil.com/x',
      '//en//evil.com',
      '//',
    ]) {
      for (const locale of ['pt', 'en'] as const) {
        const href = localizePath(path, locale);
        expect(new URL(href, `${origin}${path}`).origin, `${path} → ${href}`).toBe(origin);
      }
    }
  });

  it('stripLocale e localizePath são lineares num caminho com milhares de barras (#558)', () => {
    // Dez vezes mais barras não custam mais que dez caminhos menores (#746: razão, não teto em ms).
    for (const path of [
      (s: string) => `${s}a`,
      (s: string) => `/en${s}a`,
      (s: string) => `/a${s}a`,
    ]) {
      const ratio = growthRatio((size) => {
        const input = path('/'.repeat(size));
        return () => {
          stripLocale(input);
          localizePath(input, 'pt');
          localizePath(input, 'en');
        };
      }, 1600);
      expect(ratio, path('//')).toBeLessThan(LINEAR_RATIO_MAX);
    }
  });

  it('knows the Home in both locales', () => {
    expect(isHomePath('/')).toBe(true);
    expect(isHomePath('/en')).toBe(true);
    expect(isHomePath('/en/')).toBe(true);
    expect(isHomePath('/about')).toBe(false);
    expect(isHomePath('/en/about')).toBe(false);
  });

  it('isHomePath: só barras depois do idioma é Home, o resto não', () => {
    for (const path of ['/', '/en', '/en/', '//', '/en//', '']) {
      expect(isHomePath(path), path).toBe(true);
    }
    for (const path of ['/archive', '/en/archive', '/archive/', '//a', '/english']) {
      expect(isHomePath(path), path).toBe(false);
    }
  });

  it('isHomePath é linear num caminho com milhares de barras (#602)', () => {
    // O NavMenu chama isHomePath no SSR de toda página, com o caminho da URL. A regex antiga
    // (`/\/+$/` sem âncora) era quadrática aqui: ~170 ms de CPU por requisição com 16 mil barras.
    const path = `${'/'.repeat(16_000)}a`;
    expect(isHomePath(path)).toBe(false);
    expect(isHomePath(`/en${path}`)).toBe(false);
    // Dez vezes mais barras não custam mais que dez caminhos menores (#746: razão, não teto em ms).
    const ratio = growthRatio((size) => {
      const input = `${'/'.repeat(size)}a`;
      return () => {
        isHomePath(input);
        isHomePath(`/en${input}`);
      };
    }, 1600);
    expect(ratio).toBeLessThan(LINEAR_RATIO_MAX);
  });
});

describe('preferredLocale', () => {
  it('uses the highest-weighted language', () => {
    expect(preferredLocale('pt-BR,pt;q=0.9,en;q=0.8')).toBe('pt');
    expect(preferredLocale('en-US,en;q=0.9,pt;q=0.8')).toBe('en');
    expect(preferredLocale('en;q=0.5,pt-PT;q=0.9')).toBe('pt');
    expect(preferredLocale('fr-FR,fr;q=0.9')).toBe('en');
    expect(preferredLocale('PT')).toBe('pt');
  });

  it('says nothing for an absent or wildcard header', () => {
    expect(preferredLocale(null)).toBeNull();
    expect(preferredLocale('')).toBeNull();
    expect(preferredLocale('*')).toBeNull();
    expect(preferredLocale('en;q=0')).toBeNull();
  });
});

describe('localeRedirect', () => {
  it('sends a non-Portuguese first visit to the same page in /en', () => {
    expect(localeRedirect({ pathname: '/', acceptLanguage: 'en-US' })).toBe('/en');
    expect(
      localeRedirect({ pathname: '/showcase/langart', search: '?x=1', acceptLanguage: 'de' })
    ).toBe('/en/showcase/langart?x=1');
  });

  it('keeps Portuguese browsers and visitors without a language on PT', () => {
    expect(localeRedirect({ pathname: '/about', acceptLanguage: 'pt-BR' })).toBeNull();
    expect(localeRedirect({ pathname: '/about' })).toBeNull();
  });

  it('respects the saved choice over the browser', () => {
    expect(localeRedirect({ pathname: '/about', cookie: 'pt', acceptLanguage: 'en' })).toBeNull();
    expect(localeRedirect({ pathname: '/about', cookie: 'en', acceptLanguage: 'pt-BR' })).toBe(
      '/en/about'
    );
    // Unknown cookie values fall back to the browser.
    expect(localeRedirect({ pathname: '/', cookie: 'fr', acceptLanguage: 'en' })).toBe('/en');
  });

  it('o `Location` nunca começa com duas barras (#558)', () => {
    expect(localeRedirect({ pathname: '//evil.com', acceptLanguage: 'en-US' })).toBe(
      '/en/evil.com'
    );
    expect(localeRedirect({ pathname: '///evil.com/x', search: '?a=1', cookie: 'en' })).toBe(
      '/en/evil.com/x?a=1'
    );
    expect(localeRedirect({ pathname: '/en//evil.com', cookie: 'pt' })).toBeNull();
  });

  it('never redirects an /en URL or internal paths', () => {
    expect(localeRedirect({ pathname: '/en/about', cookie: 'pt' })).toBeNull();
    expect(localeRedirect({ pathname: '/_server-islands/x', acceptLanguage: 'en' })).toBeNull();
  });
});

describe('UI strings', () => {
  it('has the same keys in PT and EN', () => {
    const keys = (value: unknown, prefix = ''): string[] =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.entries(value).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))
        : [prefix];
    expect(keys(UI.en).sort()).toEqual(keys(UI.pt).sort());
  });

  it('does not translate Archive and Branding', () => {
    expect(UI.en.nav.archive.label).toBe('Archive');
    expect(UI.en.nav.branding.label).toBe('Branding');
    expect(UI.pt.nav.archive.label).toBe('Archive');
    expect(UI.pt.nav.branding.label).toBe('Branding');
  });

  it('marca com lang="en" o inglês de propósito só na página PT (#279)', () => {
    expect(englishLangIn('pt')).toBe('en');
    expect(englishLangIn(undefined)).toBe('en');
    expect(englishLangIn('en')).toBeUndefined();
    expect(navLangOf('about', 'pt')).toBe('en');
    expect(navLangOf('archive', 'pt')).toBe('en');
    expect(navLangOf('about', 'en')).toBeUndefined();
    for (const key of ['home', 'colagens', 'branding', 'trabalhos', 'contato'] as const) {
      expect(navLangOf(key, 'pt')).toBeUndefined();
    }
    expect(
      homeNavItems('pt')
        .filter((i) => i.lang === 'en')
        .map((i) => i.label)
    ).toEqual(['About me', 'Archive']);
    expect(homeNavItems('en').some((i) => 'lang' in i)).toBe(false);
  });

  it('globo: destino e texto do nome nos dois idiomas (#584, WCAG 2.5.3)', () => {
    expect(otherLocale('pt')).toBe('en');
    expect(otherLocale('en')).toBe('pt');
    // O meio do nome do globo; o resto é a sigla (o idioma atual) e o nome do destino.
    expect(UI.pt.localeSwitch.switchTo).toBe('mudar para');
    expect(UI.en.localeSwitch.switchTo).toBe('switch to');
    expect(UI.pt.localeSwitch.names.en).toBe('English');
    expect(UI.en.localeSwitch.names.pt).toBe('Português');
  });

  it('avisa a nova aba nos dois idiomas (#279)', () => {
    expect(UI.pt.newTab).toBe('(abre em nova aba)');
    expect(UI.en.newTab).toBe('(opens in a new tab)');
  });

  it('builds the Home menu with localized labels and URLs', () => {
    const en = homeNavItems('en');
    expect(en.map((i) => i.href)).toEqual([
      '/en/about',
      '/en/archive',
      '/en/colagens',
      '/en/branding',
      '/en/trabalhos',
      '/en/contato',
    ]);
    expect(en.find((i) => i.href === '/en/trabalhos')).toMatchObject({
      label: 'Selected',
      stackedLabel: 'Works',
    });
    expect(homeNavItems('pt').find((i) => i.href === '/trabalhos')).toMatchObject({
      label: 'Trabalhos',
      stackedLabel: 'Selecionados',
    });
  });

  it('derives html lang and og:locale', () => {
    expect(htmlLangOf('pt', 'pt_BR')).toBe('pt-BR');
    expect(htmlLangOf('en', 'pt_BR')).toBe('en');
    expect(ogLocaleOf('pt', 'pt_BR')).toBe('pt_BR');
    expect(ogLocaleOf('en', 'pt_BR')).toBe('en_US');
  });
});
