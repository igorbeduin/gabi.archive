import RotateOnScroll from './RotateOnScroll.astro';
import './RotateOnScroll.styles.scss';

const meta = {
  title: 'Components/RotateOnScroll',
  component: RotateOnScroll,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Composition de rotação contínua por scroll (ScrollObserver + GSAP). Enquanto houver scroll (qualquer direção), acumula ângulo; no idle mantém o ângulo atual (não reseta a 0°). Diferente de `TiltOnScroll`, que inclina temporariamente e volta ao repouso. Uso: `<RotateOnScroll direction="counterclockwise"><slot /></RotateOnScroll>`.',
      },
    },
  },
  argTypes: {
    enable: {
      control: 'boolean',
      description: 'Liga a rotação por scroll (ScrollObserver + GSAP).',
    },
    direction: {
      control: 'select',
      options: ['clockwise', 'counterclockwise'],
      description: 'Sentido do giro contínuo. Default clockwise.',
    },
    speed: {
      control: 'number',
      description: 'Graus acumulados por unidade de |deltaY|. Default 0.075.',
    },
    pivot: {
      control: 'text',
      description: 'Pivô: preset (center, top, …) ou transform-origin CSS. Default center.',
    },
  },
  args: {
    // Storybook: static — avoid wheel listeners fighting docs iframe.
    enable: false,
    direction: 'clockwise',
    speed: 0.075,
    pivot: 'center',
  },
};

export default meta;

/** Defaults (clockwise). */
export const Default = {};

/** Sentido anti-horário. */
export const Counterclockwise = {
  args: {
    direction: 'counterclockwise',
  },
};

/** Demo com rotação ativa (útil para testar pivô / velocidade no canvas). */
export const ScrollSpin = {
  args: {
    enable: true,
    direction: 'clockwise',
    speed: 0.075,
    pivot: 'center',
  },
};
