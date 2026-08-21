import StarredLabel from './StarredLabel.astro';
import './StarredLabel.styles.scss';

const meta = {
  title: 'Components/StarredLabel',
  component: StarredLabel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Rótulo empilhado com a estrela grande (`/images/estrela.png`) acima do texto. Na Home, GraphicDesigner e MultimediaArtist passam as linhas; o `CollageEditable` e o posicionamento (`.collage__text--designer` / `--artista`) ficam no wrapper da página. Tilt por scroll fica no composition `TiltOnScroll`.',
      },
    },
  },
  argTypes: {
    lines: {
      control: 'object',
      description: 'Linhas do rótulo, de cima para baixo.',
    },
  },
  args: {
    lines: ['DESIGNER', 'GRÁFICO'],
  },
};

export default meta;

/** Cópia do bloco DESIGNER / GRÁFICO na Home. */
export const GraphicDesigner = {};

/** Cópia do bloco ARTISTA / MULTIMÍDIA na Home. */
export const MultimediaArtist = {
  args: {
    lines: ['ARTISTA', 'MULTIMÍDIA'],
  },
};
