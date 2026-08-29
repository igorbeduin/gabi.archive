import TextComposition from './TextComposition.astro';
import './TextComposition.styles.scss';

const meta = {
  title: 'Components/TextComposition',
  component: TextComposition,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Composition item de texto reutilizável: cópia + família/tamanho/peso/itálico. HUD no Debug da Home (`#home-container[data-debug-active]`). Persist por `id` em `gabi:home-collage` → `texts`.',
      },
    },
  },
  argTypes: {
    id: { control: 'text' },
    text: { control: 'text' },
    textSize: {
      control: 'select',
      options: ['xs', 'sm', 'base', 'lg', 'xl'],
    },
    fontWeight: {
      control: 'select',
      options: ['regular', 'bold'],
    },
    fontFamily: {
      control: 'select',
      options: ['body', 'display', 'pixel'],
    },
    italic: { control: 'boolean' },
  },
  args: {
    id: 'hint',
    text: '(° ｡ * Fique à vontade para explorar todas as sessões * ｡ °)',
    textSize: 'xs',
    fontWeight: 'regular',
    fontFamily: 'body',
    italic: false,
  },
};

export default meta;

export const Default = {};

export const DisplayBold = {
  args: {
    id: 'navLabel',
    text: 'Arquivo',
    textSize: 'lg',
    fontWeight: 'bold',
    fontFamily: 'display',
  },
};

export const PixelItalic = {
  args: {
    id: 'caption',
    text: 'explore',
    textSize: 'base',
    fontFamily: 'pixel',
    italic: true,
  },
};
