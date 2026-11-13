import DynamicTitle from './DynamicTitle.astro';
// O SSR do Storybook devolve o HTML do Astro, mas o CSS importado no
// frontmatter do .astro não chega ao iframe — carrega aqui no client.
import './DynamicTitle.styles.scss';

const meta = {
  title: 'Components/DynamicTitle',
  component: DynamicTitle,
  tags: ['autodocs'],
  argTypes: {
    text: { control: 'text' },
    tag: {
      control: 'select',
      options: ['h1', 'h2', 'h3', 'span', 'p'],
    },
    size: {
      control: 'select',
      options: ['xl', '2xl', '3xl', 'hero'],
    },
    preserveCase: { control: 'boolean' },
    letterSpacing: {
      control: { type: 'range', min: -1.0, max: 0.1, step: 0.01 },
      description: 'Letter-spacing (em). Número unitless → append em',
    },
  },
  args: {
    text: 'Archive',
    tag: 'h2',
    size: '2xl',
    preserveCase: false,
    letterSpacing: -0.05,
  },
};

export default meta;

/** Rótulo padrão (minúsculas no restante). */
export const Default = {};

/** Nome próprio — sem forçar lowercase no restante. */
export const PreserveCase = {
  args: {
    text: 'Fylhas do Dragão',
    size: '3xl',
    preserveCase: true,
  },
};

export const Hero = {
  args: {
    text: 'Gabi',
    size: 'hero',
    tag: 'h1',
  },
};
