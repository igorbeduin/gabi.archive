import HomeNavHint from './HomeNavHint.astro';
import './HomeNavHint.styles.scss';

const meta = {
  title: 'Components/HomeNavHint',
  component: HomeNavHint,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Linha de convite acima da navegação da Home. Na Home, HomeNav envolve com `CollageEditable` id=`hint` e `COLLAGE_HINT_CONFIG` (`collage__hint` no wrapper; controles de textSize + fontWeight no debug).',
      },
    },
  },
  argTypes: {
    text: { control: 'text' },
  },
  args: {
    text: '(° ｡ * Fique à vontade para explorar todas as sessões * ｡ °)',
    class: 'collage__hint',
  },
};

export default meta;

/** Texto padrão da Home. */
export const Default = {};

/** Texto customizado via Controls. */
export const CustomText = {
  args: {
    text: '(° ｡ * Explore o acervo * ｡ °)',
  },
};
