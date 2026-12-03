import StarredLabel from './StarredLabel.astro';
import './StarredLabel.styles.scss';
// Variáveis do desenho do DESIGNER na Home (story `Lettering`, #706).
import '../CollageEditable/CollageEditable.styles.scss';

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

/**
 * Desenho do Figma com texto de verdade (#706), como o DESIGNER GRÁFICO da Home: a classe da peça
 * (`.collage__text--designer.collage-editable`) traz a caixa de 200 × 212 e as variáveis
 * `--starred-label-*` medidas contra a imagem antiga.
 */
export const Lettering = {
  args: {
    lines: ['DESIGNER', 'GRÁFICO'],
    lettering: true,
    class: 'collage__text--designer collage-editable',
    star: {
      src: '/images/estrela-80.webp',
      srcset: '/images/estrela-80.webp 80w, /images/estrela-160.webp 160w',
      sizes: '79px',
      width: 80,
      height: 76,
    },
  },
};
