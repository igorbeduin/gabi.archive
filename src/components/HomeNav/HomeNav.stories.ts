import HomeNav from './HomeNav.astro';
import { defaultHomeNavItems } from './home-nav';
// O SSR do Storybook devolve o HTML do Astro, mas o CSS importado no
// frontmatter do .astro não chega ao iframe — carrega aqui no client.
import '../DynamicTitle/DynamicTitle.styles.scss';
import '../HaloTitle/HaloTitle.styles.scss';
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
          'Menu do rodapé da Home. Cada item leva `href` (navegação) e `haloColor` (outline/halo do HaloTitle).',
      },
    },
  },
  argTypes: {
    items: {
      control: 'object',
      description: 'Array tipado: `{ href, label, haloColor, stackedLabel? }` por item.',
    },
    showHint: { control: 'boolean' },
    hint: { control: 'text' },
    trabalhosLineHeight: {
      control: { type: 'range', min: 0.85, max: 1.05, step: 0.005 },
      description:
        'Leading unitless do stack Trabalhos / Selecionados → margin-top da 2ª linha ((lh − 1) × 150px; 0.9 ≡ −15px)',
    },
    trabalhosStackedOffset: {
      control: { type: 'range', min: -1.2, max: 0, step: 0.01 },
      description:
        'Offset horizontal unitless da 2ª linha (× $text-xl) → translateX + padding-left; −0.67 alinha "l" sob "T"',
    },
  },
  args: {
    items: [...defaultHomeNavItems],
    showHint: true,
    hint: '(° ｡ * Fique à vontade para explorar todas as sessões * ｡ °)',
    trabalhosLineHeight: 0.9,
    trabalhosStackedOffset: -0.67,
  },
};

export default meta;

/** Links e cores reais da Home. */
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
