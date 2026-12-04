import HaloTitle from './HaloTitle.astro';
import '../DynamicTitle/DynamicTitle.styles.scss';
import './HaloTitle.styles.scss';

const meta = {
  title: 'Components/HaloTitle',
  component: HaloTitle,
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
    haloColor: { control: 'color' },
    fillColor: { control: 'color' },
    haloThickness: {
      control: { type: 'range', min: 0.1, max: 0.6, step: 0.01 },
      description: 'Espessura do halo (em) → feMorphology dilate radius',
    },
    haloSoftness: {
      control: { type: 'range', min: 0, max: 0.2, step: 0.005 },
      description: 'Blur pós-dilate (em). 0 = cantos mais quadrados; ~0.06 = silhueta mais redonda',
    },
    haloThreshold: {
      control: { type: 'range', min: 0, max: 0.9, step: 0.05 },
      description: 'Corte de alpha após blur (mais alto = silhueta mais apertada)',
    },
    letterSpacing: {
      control: { type: 'range', min: -1.0, max: 0.1, step: 0.01 },
      description: 'Letter-spacing (em) nas duas camadas. Número unitless → append em',
    },
    popOnHover: {
      control: 'boolean',
      description:
        'No hover, sobe o stack e revela ghost (anel tracejado preto da silhueta do halo). false = hover dos consumidores intacto',
    },
    popOffset: {
      control: { type: 'range', min: 0.25, max: 1.5, step: 0.01 },
      description: 'Lift vertical no hover (em). Número unitless → append em. Default 0.25em',
    },
    popDashThickness: {
      control: { type: 'range', min: 0.01, max: 0.12, step: 0.005 },
      description: 'Espessura do stroke do ghost / SVG path (em). Default 0.04em',
    },
    popDashLength: {
      control: { type: 'range', min: 0.04, max: 0.4, step: 0.01 },
      description: 'Comprimento de cada traço stroke-dasharray (em). Default 0.12em',
    },
    popDashGap: {
      control: { type: 'range', min: 0.02, max: 0.3, step: 0.01 },
      description: 'Espaço entre traços stroke-dasharray (em). Default 0.08em',
    },
  },
  args: {
    text: 'About me',
    tag: 'h2',
    size: '2xl',
    preserveCase: false,
    haloColor: '#FDC5F6',
    fillColor: '#1a1a1a',
    haloThickness: 0.12,
    haloSoftness: 0.02,
    haloThreshold: 0,
    letterSpacing: -0.05,
    popOnHover: false,
    popOffset: 0.25,
    popDashThickness: 0.04,
    popDashLength: 0.12,
    popDashGap: 0.08,
  },
};

export default meta;

export const Default = {};

/** Próximo da prancha de referência (About me + halo rosa). */
export const ReferenceAboutMe = {
  args: {
    text: 'About me',
    size: '3xl',
    haloColor: '#FDC5F6',
    fillColor: '#1a1a1a',
  },
};

/** Dilate puro (sem blur) — cantos mais “quadrados”. */
export const SharpDilate = {
  args: {
    text: 'Archive',
    size: '3xl',
    haloColor: '#d5d3e5',
    fillColor: '#1a1a1a',
    haloThickness: 0.36,
    haloSoftness: 0,
    haloThreshold: 0.5,
  },
};

/** Dilate + blur + threshold — silhueta mais redonda (sticker). */
export const SoftRounded = {
  args: {
    text: 'Archive',
    size: '3xl',
    haloColor: '#d5d3e5',
    fillColor: '#1a1a1a',
    haloThickness: 0.36,
    haloSoftness: 0.12,
    haloThreshold: 0.4,
  },
};

export const MenuPink = {
  args: {
    text: 'About me',
    haloColor: '#ffc6f7',
  },
};

export const MenuLilac = {
  args: {
    text: 'Archive',
    haloColor: '#d5d3e5',
  },
};

export const MenuPurple = {
  args: {
    text: 'Branding',
    haloColor: '#ae90ba',
  },
};

export const ThickHalo = {
  args: {
    text: 'Contato',
    size: '3xl',
    haloColor: '#bccacb',
    haloThickness: 0.4,
    haloSoftness: 0.07,
  },
};

export const PreserveCase = {
  args: {
    text: 'Fylhas do Dragão',
    size: '3xl',
    preserveCase: true,
    haloColor: '#95b7b7',
  },
};

export const OnDark = {
  args: {
    text: 'Contato',
    haloColor: '#FDC5F6',
    fillColor: '#f5f5f0',
  },
  globals: {
    backgrounds: { value: 'dark' },
  },
};

/**
 * Hover: stack sobe (`popOffset`); no slot original, ghost = path SVG
 * tracejado no perímetro da silhueta do halo (não outline dos glifos).
 */
export const PopOnHover = {
  args: {
    text: 'About me',
    size: '3xl',
    haloColor: '#FDC5F6',
    fillColor: '#1a1a1a',
    haloThickness: 0.18,
    haloSoftness: 0.04,
    popOnHover: true,
    popOffset: 0.35,
    popDashThickness: 0.03,
    popDashLength: 0.09,
    popDashGap: 0.07,
  },
};
