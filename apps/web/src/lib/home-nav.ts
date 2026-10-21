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
};

/** Items canônicos da Home (cores amostradas da prancha — item 7.30). */
export const defaultHomeNavItems: readonly HomeNavItem[] = [
  { href: '/about', label: 'About me', haloColor: '#f795e6' },
  { href: '/archive', label: 'Archive', haloColor: '#3795f0' },
  { href: '/colagens', label: 'Colagens', haloColor: '#ffb07c' },
  { href: '/branding', label: 'Branding', haloColor: '#f8e68a' },
  {
    href: '/trabalhos',
    label: 'Trabalhos',
    haloColor: '#92e8a9',
    stackedLabel: 'Selecionados',
  },
  { href: '/contato', label: 'Contato', haloColor: '#4bf0f6' },
];
