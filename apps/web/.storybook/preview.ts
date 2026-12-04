import type { Preview } from '@storybook-astro/framework';

import './preview.scss';
// CSS dos componentes Astro no iframe: o Container SSR não hoist as folhas
// importadas no frontmatter do .astro.
import '../src/components/ui/DynamicTitle/DynamicTitle.styles.scss';
import '../src/components/ui/HaloTitle/HaloTitle.styles.scss';
import '../src/components/pages-content/Home/components/HomeNav/HomeNav.styles.scss';

const preview: Preview = {
  parameters: {
    layout: 'centered',
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    backgrounds: {
      default: 'light',
      options: [
        { name: 'light', value: '#f2f2f2' },
        { name: 'pink', value: '#ffc6f7' },
        { name: 'dark', value: '#0a0a0a' },
      ],
    },
  },
  initialGlobals: {
    backgrounds: { value: 'light' },
  },
};

export default preview;
