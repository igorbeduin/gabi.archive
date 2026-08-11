import HomeNav from './HomeNav.astro';
import { defaultHomeNavItems } from './home-nav';
// O SSR do Storybook devolve o HTML do Astro, mas o CSS importado no
// frontmatter do .astro não chega ao iframe — carrega aqui no client.
import '../DynamicTitle/DynamicTitle.styles.scss';
import '../CollageEditable/CollageEditable.styles.scss';
import '../HaloTitle/HaloTitle.styles.scss';
import '../HomeNavHint/HomeNavHint.styles.scss';
import './HomeNav.styles.scss';

const meta = {
  title: 'Components/HomeNav',
  component: HomeNav,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Menu do rodapé da Home. Hint via `HomeNavHint` dentro de `CollageEditable` id=`hint` (`COLLAGE_HINT_CONFIG`: ângulo/escala + textSize + fontWeight). Links dentro de `CollageEditable` id=`nav` (`COLLAGE_NAV_CONFIG`: gap + size tipográfico; sem rotação). Cada item leva `href` e `haloColor`. HaloTitles com `popOnHover` (lift + ghost tracejado no hover/focus do link).',
      },
    },
  },
  argTypes: {
    items: {
      control: 'object',
      description: 'Array tipado: `{ href, label, haloColor, stackedLabel? }` por item.',
    },
    showHint: {
      control: 'boolean',
      description: 'Quando true (default), renderiza HomeNavHint com `hint`.',
    },
    hint: {
      control: 'text',
      description: 'Texto passado a HomeNavHint (slot `hint` sobrescreve).',
    },
    trabalhosLineHeight: {
      control: { type: 'range', min: 0.85, max: 1.05, step: 0.005 },
      description:
        'Leading unitless do stack Trabalhos / Selecionados → margin-top da 2ª linha ((lh − 1) × 150px; 0.94 ≡ −9px)',
    },
    trabalhosStackedOffset: {
      control: { type: 'range', min: -1.5, max: 0, step: 0.01 },
      description:
        'Offset horizontal unitless da 2ª linha (× --nav-size-token) → translateX + padding-left; default −1',
    },
    itemSize: {
      control: 'select',
      options: ['xl', '2xl', '3xl', 'hero'],
      description: 'Token tipográfico DynamicTitle / HaloTitle nos links do menu.',
    },
    itemGap: {
      control: { type: 'range', min: 0, max: 4, step: 0.05 },
      description: 'Gap entre itens do menu em rem (`--nav-gap`).',
    },
  },
  args: {
    items: [...defaultHomeNavItems],
    showHint: true,
    hint: '(° ｡ * Fique à vontade para explorar todas as sessões * ｡ °)',
    trabalhosLineHeight: 0.94,
    trabalhosStackedOffset: -1,
    itemSize: 'xl',
    itemGap: 1.5,
  },
};

export default meta;

/** Links e cores reais da Home (com HomeNavHint). */
export const Default = {};

/** Sem a linha de hint — só a nav. */
export const WithoutHint = {
  args: {
    showHint: false,
  },
};

/** Exemplo com href/haloColor alterados via args (útil no Controls). */
export const CustomItems = {
  args: {
    items: [
      { href: '/about', label: 'About me', haloColor: '#f795e6' },
      { href: '/archive', label: 'Archive', haloColor: '#3795f0' },
      {
        href: '/trabalhos',
        label: 'Trabalhos',
        haloColor: '#92e8a9',
        stackedLabel: 'Selecionados',
      },
    ],
  },
};
