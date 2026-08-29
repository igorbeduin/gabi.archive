import TiltOnScroll from './TiltOnScroll.astro';
import './TiltOnScroll.styles.scss';

const meta = {
  title: 'Components/TiltOnScroll',
  component: TiltOnScroll,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    docs: {
      description: {
        component:
          'Composition de tilt por scroll (ScrollObserver + GSAP). Envolve qualquer slot — na Home envolve `StarredLabel` em GraphicDesigner / MultimediaArtist e o PearlWordmark. Defaults: pivô center, 8°, 0.45s, fade 0.55. Use `fade={0}` / `false` para tilt sem fade de opacidade.',
      },
    },
  },
  argTypes: {
    enable: {
      control: 'boolean',
      description: 'Liga o tilt por scroll (ScrollObserver + GSAP).',
    },
    pivot: {
      control: 'text',
      description: 'Pivô: preset (center, top, …) ou transform-origin CSS. Default center.',
    },
    angle: {
      control: 'number',
      description: 'Amplitude máxima em graus. Default 8 (chaveiro: 18).',
    },
    speed: {
      control: 'number',
      description: 'Duração do tween em segundos (maior = mais lento). Default 0.45.',
    },
    fade: {
      control: { type: 'range', min: 0, max: 1, step: 0.05 },
      description:
        'Queda de opacidade no tilt (0–1). Default 0.55 (tilt=1 → opacity 0.45). Use 0 ou false para tilt sem fade (PearlWordmark).',
    },
    invert: {
      control: 'boolean',
      description:
        'Inverte o sentido do tilt no scroll (oposto ao default / chaveiro). Default false.',
    },
  },
  args: {
    // Storybook: static — avoid wheel listeners fighting docs iframe.
    enable: false,
    pivot: 'center',
    angle: 8,
    speed: 0.45,
    fade: 0.55,
    invert: false,
  },
};

export default meta;

/** Defaults (Designer). */
export const Default = {};

/** Artista: tilt invertido. */
export const Invert = {
  args: {
    invert: true,
  },
};

/** Demo com tilt ativo (útil para testar pivô / ângulo / velocidade no canvas). */
export const ScrollTilt = {
  args: {
    enable: true,
    pivot: 'center',
    angle: 8,
    speed: 0.45,
    fade: 0.55,
    invert: false,
  },
};

/** Tilt sem queda de opacidade (PearlWordmark). */
export const NoFade = {
  args: {
    enable: true,
    fade: 0,
  },
};
