import type { CollageEditorConfig } from '../../ui/CollageEditable/collage-editable-config';
import {
  COLLAGE_IMAGE_CONFIG,
  collageConfig,
} from '../../ui/CollageEditable/collage-editable-config';

export type ColagensPiece = {
  id: string;
  src: string;
  width: number;
  height: number;
  alt: string;
  className: string;
  config: CollageEditorConfig;
};

/** Sticker set already in `public/images` — flor-suave was stored for this page. */
export const COLAGENS_PIECES: readonly ColagensPiece[] = [
  {
    id: 'flor-suave',
    src: '/images/flor-suave.webp',
    width: 1208,
    height: 1400,
    alt: 'Flor suave',
    className: 'colagens__piece--flor',
    config: collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: -12, scaleDefault: 1 }),
  },
  {
    id: 'polaroid',
    src: '/images/polaroid.png',
    width: 1080,
    height: 1080,
    alt: 'Polaroid',
    className: 'colagens__piece--polaroid',
    config: collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: 8 }),
  },
  {
    id: 'chaveiro',
    src: '/images/chaveiro.png',
    width: 700,
    height: 650,
    alt: 'Chaveiro estrela',
    className: 'colagens__piece--chaveiro',
    config: collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: -22 }),
  },
  {
    id: 'estrela',
    src: '/images/estrela.png',
    width: 256,
    height: 243,
    alt: 'Estrela',
    className: 'colagens__piece--estrela',
    config: collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: 18 }),
  },
  {
    id: 'coelho-head',
    src: '/images/coelho_head.png',
    width: 1080,
    height: 1080,
    alt: 'Cabeça de coelho',
    className: 'colagens__piece--coelho-head',
    config: collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: -6 }),
  },
  {
    id: 'coelho-full',
    src: '/images/coelho_full.png',
    width: 1080,
    height: 1080,
    alt: 'Coelho',
    className: 'colagens__piece--coelho-full',
    config: collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: 10 }),
  },
  {
    id: 'relogio',
    src: '/images/relogio.png',
    width: 1080,
    height: 1080,
    alt: 'Relógio',
    className: 'colagens__piece--relogio',
    config: collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: -16 }),
  },
  {
    id: 'gabi-perolas',
    src: '/images/gabi-perolas.png',
    width: 900,
    height: 834,
    alt: 'Gabi em pérolas',
    className: 'colagens__piece--perolas',
    config: collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: 4 }),
  },
];
