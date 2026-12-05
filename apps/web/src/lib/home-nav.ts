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
  /** Sobra da caixa do rótulo empilhado em volta da tinta, ver `STACKED_LABEL_TRIM` (#709). */
  stackedTrim?: StackedLabelTrim;
};

export { HOME_NAV_GAP_REM } from './home-nav-gap';

/** Sobra de cada lado, em fator do token tipográfico do menu (`--nav-size-token`). */
export type StackedLabelTrim = { start: number; end: number };

/**
 * Sobra da caixa do rótulo empilhado em volta da tinta, por idioma (#709). A caixa tem a largura
 * da linha mais larga mais o recuo de "Selecionados"; as linhas ficam centradas e deslocadas, então
 * a tinta não encosta nas bordas: no PT sobram 34,6 px de desenho à direita de "Trabalhos"
 * ((269,5 − 207,1) / 2 + o recuo de 3,4 da 1ª linha), no EN 6,7 à esquerda de "Works" e 3,4 à
 * direita de "Selected". A sobra depende da largura dos rótulos, que o CSS não mede: o HomeNav a
 * desconta na margem do link, e o vão entre os itens fica o mesmo. Medido com a Archivo Narrow e os
 * deslocamentos padrão do mixin `stacked-nav-label`; o E2E `home-nav-spacing.spec.ts` acusa se a
 * fonte, os rótulos ou os deslocamentos mudarem. Vale só para os recuos padrão: com um recuo por
 * prop do HomeNav, a sobra não é aplicada. Com a fonte de fallback, antes de a Archivo Narrow
 * carregar, variam uns px os vãos com sobra: no PT, só o de "Trabalhos" a "Contato"; no EN, os
 * dois vizinhos de "Selected / Works".
 */
const STACKED_LABEL_TRIM: Record<Locale, StackedLabelTrim> = {
  pt: { start: 0, end: 0.608 },
  en: { start: 0.118, end: 0.06 },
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
      ...(nav[key].stacked
        ? { stackedLabel: nav[key].stacked, stackedTrim: STACKED_LABEL_TRIM[locale] }
        : {}),
      ...(lang ? { lang } : {}),
    };
  });
}

/** Items canônicos da Home (PT). */
export const defaultHomeNavItems: readonly HomeNavItem[] = homeNavItems('pt');
