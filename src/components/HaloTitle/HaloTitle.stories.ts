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
    letterSpacing: -0.1,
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
    haloColor: '#3795f0',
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
    haloColor: '#3795f0',
    fillColor: '#1a1a1a',
    haloThickness: 0.36,
    haloSoftness: 0.12,
    haloThreshold: 0.4,
  },
};

export const MenuPink = {
  args: {
    text: 'About me',
    haloColor: '#f795e6',
  },
};

export const MenuBlue = {
  args: {
    text: 'Archive',
    haloColor: '#3795f0',
  },
};

export const MenuYellow = {
  args: {
    text: 'Branding',
    haloColor: '#f8e68a',
  },
};

export const ThickHalo = {
  args: {
    text: 'Contato',
    size: '3xl',
    haloColor: '#4bf0f6',
    haloThickness: 0.4,
    haloSoftness: 0.07,
  },
};

export const PreserveCase = {
  args: {
    text: 'Fylhas do Dragão',
    size: '3xl',
    preserveCase: true,
    haloColor: '#92e8a9',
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
