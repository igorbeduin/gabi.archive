import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // O mesmo `@lib/*` do tsconfig: o `archive-board.ts` importa por ele (#458).
  resolve: { alias: { '@lib': fileURLToPath(new URL('./src/lib', import.meta.url)) } },
  test: {
    include: ['tests/unit/**/*.{test,spec}.ts'],
    exclude: ['tests/unit/r2-functions.test.ts'],
  },
});
