import { defaultHomeNavItems, HOME_NAV_GAP_REM } from '@lib/home-nav';
import HomeNav from './HomeNav.astro';
// O SSR do Storybook devolve o HTML do Astro, mas o CSS importado no
// frontmatter do .astro não chega ao iframe — carrega aqui no client.
import '@ui/DynamicTitle/DynamicTitle.styles.scss';
import '@ui/CollageEditable/CollageEditable.styles.scss';
import '@ui/HaloTitle/HaloTitle.styles.scss';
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
          'Barra de menu da Home (`<nav class="collage__nav">`). Na Home fica numa `HomeSection` id=`nav` (`collage__nav-editor`, arraste só em Y), depois da `HomeSection` da dica (`HomeNavHint`); não é item do `CollageEditable`. O vão entre os itens vem da prop `itemGap` (`HOME_NAV_GAP_REM`, o vão do Figma, igual entre todos os itens, #709, #769). Cada item leva `href` e `haloColor`. HaloTitles com `popOnHover` (lift + ghost tracejado no hover/focus do link).',
      },
    },
  },
  argTypes: {
    items: {
      control: 'object',
      description: 'Array tipado: `{ href, label, haloColor, stackedLabel? }` por item.',
    },
    trabalhosLineHeight: {
      control: { type: 'range', min: 0.85, max: 1.05, step: 0.005 },
      description:
        'Leading unitless do stack Trabalhos / Selecionados → margin-top da 2ª linha ((lh − 1) × 150px, #510); sem valor, vale o default do mixin `stacked-nav-label`',
    },
    trabalhosStackedOffset: {
      control: { type: 'range', min: -1.5, max: 0, step: 0.01 },
      description:
        'Offset horizontal unitless da 2ª linha (× --nav-size-token) → translateX + padding-left; sem valor, vale o default do mixin',
    },
    trabalhosFirstOffset: {
      control: { type: 'range', min: -0.5, max: 0.5, step: 0.01 },
      description:
        'Offset horizontal unitless da 1ª linha (× --nav-size-token) → left (#510); sem valor, vale o default do mixin',
    },
    itemSize: {
      control: 'select',
      options: ['xl', '2xl', '3xl', 'hero'],
      description: 'Token tipográfico DynamicTitle / HaloTitle nos links do menu.',
    },
    itemGap: {
      control: { type: 'range', min: 0, max: 5, step: 0.025 },
      description: 'Gap entre itens do menu em rem (`--nav-gap`).',
    },
  },
  // Sem os três ajustes do stack: vale o default do mixin (fonte única, #532).
  args: {
    items: [...defaultHomeNavItems],
    itemSize: 'xl',
    itemGap: HOME_NAV_GAP_REM,
  },
};

export default meta;

/** Links e cores reais da Home (só a nav; hint é `HomeNavHint`). */
export const Default = {};

/** Exemplo com href/haloColor alterados via args (útil no Controls). */
export const CustomItems = {
  args: {
    items: [
      { href: '/about', label: 'About me', haloColor: '#ffc6f7' },
      { href: '/archive', label: 'Archive', haloColor: '#d5d3e5' },
      {
        href: '/trabalhos',
        label: 'Trabalhos',
        haloColor: '#95b7b7',
        stackedLabel: 'Selecionados',
      },
    ],
  },
};
