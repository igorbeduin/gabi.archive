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
          'Rótulo empilhado com a estrela grande (`/images/estrela.png`) acima do texto. Na Home, GraphicDesigner e MultimediaArtist passam as linhas; o `CollageEditable` e o posicionamento (`.collage__text--designer` / `--artista`) ficam no wrapper da página. Scroll tilt (opcional) reusa ScrollObserver como o chaveiro, com pivô no centro e ângulo/velocidade menores por padrão.',
      },
    },
  },
  argTypes: {
    lines: {
      control: 'object',
      description: 'Linhas do rótulo, de cima para baixo.',
    },
    scrollRotate: {
      control: 'boolean',
      description: 'Liga o tilt por scroll (ScrollObserver + GSAP).',
    },
    scrollPivot: {
      control: 'text',
      description: 'Pivô: preset (center, top, …) ou transform-origin CSS. Default center.',
    },
    scrollRotationAngle: {
      control: 'number',
      description: 'Amplitude máxima em graus. Default 8 (chaveiro: 18).',
    },
    scrollRotationSpeed: {
      control: 'number',
      description: 'Duração do tween em segundos (maior = mais lento). Default 0.45.',
    },
    scrollTiltFade: {
      control: { type: 'range', min: 0, max: 1, step: 0.05 },
      description: 'Queda de opacidade no tilt (0–1). Default 0.55 (tilt=1 → opacity 0.45).',
    },
    scrollTiltInvert: {
      control: 'boolean',
      description:
        'Inverte o sentido do tilt no scroll (oposto ao default / chaveiro). Default false.',
    },
  },
  args: {
    lines: ['DESIGNER', 'GRÁFICO'],
    // Storybook: static — avoid wheel listeners fighting docs iframe.
    scrollRotate: false,
  },
};

export default meta;

/** Cópia do bloco DESIGNER / GRÁFICO na Home. */
export const GraphicDesigner = {};

/** Cópia do bloco ARTISTA / MULTIMÍDIA na Home (tilt invertido). */
export const MultimediaArtist = {
  args: {
    lines: ['ARTISTA', 'MULTIMÍDIA'],
    scrollTiltInvert: true,
  },
};

/** Demo com tilt ativo (útil para testar pivô / ângulo / velocidade no canvas). */
export const ScrollTilt = {
  args: {
    lines: ['DESIGNER', 'GRÁFICO'],
    scrollRotate: true,
    scrollPivot: 'center',
    scrollRotationAngle: 8,
    scrollRotationSpeed: 0.45,
    scrollTiltFade: 0.55,
    scrollTiltInvert: false,
  },
};
