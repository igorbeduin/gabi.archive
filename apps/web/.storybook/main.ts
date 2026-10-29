import type { StorybookConfig } from '@storybook-astro/framework';

const config: StorybookConfig = {
  stories: ['../src/components/**/*.stories.@(js|jsx|ts|tsx)'],
  staticDirs: ['../public'],
  // Sem telemetria: o `agent:quality` roda este build em toda execução (#185).
  core: { disableTelemetry: true },
  framework: {
    name: '@storybook-astro/framework',
    options: {},
  },
  // Sem `additionalData` (#185): cada folha SCSS faz `@use '@gabi/styles' as *;`. O SSR e os
  // builds internos do storybook-astro sobem Vite sem esta config e sem o `vite.css` do astro.config.
};

export default config;
