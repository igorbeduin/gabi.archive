import HomeNavHint from './HomeNavHint.astro';
import '@ui/TextComposition/TextComposition.styles.scss';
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
          'Primeiro consumidor de `TextComposition` (`id="hint"`). Na Home a peça fica centrada na seção Y-only `collage__hint`; cópia e tipografia persistem em `gabi:home-collage` → `texts.hint`.',
      },
    },
  },
  argTypes: {
    text: { control: 'text' },
  },
  args: {
    text: '(° ｡ * Fique à vontade para explorar todas as sessões * ｡ °)',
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
