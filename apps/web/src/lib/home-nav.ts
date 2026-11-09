import { type Locale, localizePath, type NavKey, navLangOf, ui } from './i18n';

/** Item tipado do menu da Home. */
export type HomeNavItem = {
  /** URL de navegação no click. */
  href: string;
  /** Rótulo principal (primeira linha do HaloTitle). */
  label: string;
  /** Cor do outline/halo → prop `haloColor` do HaloTitle. */
  haloColor: string;
  /**
   * Segunda linha empilhada (mesmo `href` + `haloColor`).
   * Usado em Trabalhos / Selecionados.
   */
  stackedLabel?: string;
  /** `'en'` no rótulo em inglês numa página PT (#279). */
  lang?: 'en';
};

/** Rota + cor de cada item (cores amostradas da prancha — item 7.30). */
const HOME_NAV_ROUTES: ReadonlyArray<{ key: NavKey; href: string; haloColor: string }> = [
  { key: 'about', href: '/about', haloColor: '#f795e6' },
  { key: 'archive', href: '/archive', haloColor: '#3795f0' },
  { key: 'colagens', href: '/colagens', haloColor: '#ffb07c' },
  { key: 'branding', href: '/branding', haloColor: '#f8e68a' },
  { key: 'trabalhos', href: '/trabalhos', haloColor: '#92e8a9' },
  { key: 'contato', href: '/contato', haloColor: '#4bf0f6' },
];

/** Items da Home no idioma da página: rótulos de `lib/i18n.ts`, URLs com `/en` em EN (#70). */
export function homeNavItems(locale: Locale): HomeNavItem[] {
  const { nav } = ui(locale);
  return HOME_NAV_ROUTES.map(({ key, href, haloColor }) => {
    const lang = navLangOf(key, locale);
    return {
      href: localizePath(href, locale),
      label: nav[key].label,
      haloColor,
      ...(nav[key].stacked ? { stackedLabel: nav[key].stacked } : {}),
      ...(lang ? { lang } : {}),
    };
  });
}

/** Items canônicos da Home (PT). */
export const defaultHomeNavItems: readonly HomeNavItem[] = homeNavItems('pt');
