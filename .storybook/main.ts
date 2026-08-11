import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook-astro/framework';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

// Mesmo `additionalData` do `astro.config.mjs` — o storybook-astro não
// herda `vite.css.preprocessorOptions` sozinho; sem isso, `$font-pixel` etc.
// estouram no SSR dos componentes `.astro`.
const scssAdditionalData = [
  `@use "${path.join(repoRoot, 'src/styles/_variables.scss').replace(/\\/g, '/')}" as *;`,
  `@use "${path.join(repoRoot, 'src/styles/_typography.scss').replace(/\\/g, '/')}" as *;`,
].join(' ');

const config: StorybookConfig = {
  stories: ['../src/components/**/*.stories.@(js|jsx|ts|tsx)'],
  staticDirs: ['../public'],
  framework: {
    name: '@storybook-astro/framework',
    options: {},
  },
  async viteFinal(viteConfig) {
    viteConfig.css = viteConfig.css ?? {};
    viteConfig.css.preprocessorOptions = viteConfig.css.preprocessorOptions ?? {};
    viteConfig.css.preprocessorOptions.scss = {
      ...(viteConfig.css.preprocessorOptions.scss ?? {}),
      additionalData: scssAdditionalData,
    };
    return viteConfig;
  },
};

export default config;
