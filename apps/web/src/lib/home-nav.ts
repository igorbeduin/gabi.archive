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

/**
 * Rota + cor de cada item: a paleta da Gabi (#702), tons lavados para letra preta. Cada cor fica
 * na família da que o item tinha (rosa, azul → lilás, verde, ciano → verde clarinho); pêssego e
 * amarelo, sem par na paleta, levam rosa lavado e roxinho. Os mesmos hex são os tokens
 * `$color-nav-<chave>` de `packages/styles/_variables.scss` (o About é o `$color-bg-pink`), e o
 * teste `tests/unit/home-nav-palette.test.ts` compara os dois.
 */
const HOME_NAV_ROUTES: ReadonlyArray<{ key: NavKey; href: string; haloColor: string }> = [
  { key: 'about', href: '/about', haloColor: '#ffc6f7' }, // rosa
  { key: 'archive', href: '/archive', haloColor: '#d5d3e5' }, // lilás
  { key: 'colagens', href: '/colagens', haloColor: '#e8d1e6' }, // rosa lavado
  { key: 'branding', href: '/branding', haloColor: '#ae90ba' }, // roxinho
  { key: 'trabalhos', href: '/trabalhos', haloColor: '#95b7b7' }, // verde escuro
  { key: 'contato', href: '/contato', haloColor: '#bccacb' }, // verde clarinho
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
