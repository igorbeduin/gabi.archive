export const ADMIN_DESIGN_VARIANTS = [
  {
    id: 'editorial',
    href: '/admin/designs/editorial',
    name: 'Editorial',
    blurb: 'Prancha do Acervo — moldura rosa, fileiras e tooltip.',
    bg: 'light' as const,
  },
  {
    id: 'directory',
    href: '/admin/designs/directory',
    name: 'Directory',
    blurb: 'Lista Branding/Trabalhos — tipografia hero e numeração.',
    bg: 'light' as const,
  },
  {
    id: 'studio',
    href: '/admin/designs/studio',
    name: 'Studio',
    blurb: 'About Me rosa — board arredondado e energia sticker.',
    bg: 'pink' as const,
  },
  {
    id: 'tipografico',
    href: '/admin/designs/tipografico',
    name: 'Tipográfico',
    blurb: 'Contato escuro — HaloTitle e faixas full-bleed.',
    bg: 'dark' as const,
  },
] as const;

export type AdminDesignVariantId = (typeof ADMIN_DESIGN_VARIANTS)[number]['id'];
