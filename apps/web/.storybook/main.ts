import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook-astro/framework';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const stylesDir = path.resolve(__dirname, '../../../packages/styles');

const scssAdditionalData = [
  `@use "${path.join(stylesDir, '_variables.scss').replace(/\\/g, '/')}" as *;`,
  `@use "${path.join(stylesDir, '_typography.scss').replace(/\\/g, '/')}" as *;`,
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
