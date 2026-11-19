/**
 * Preload dos `import()` no build do cliente (#550), usado pelo plugin
 * `gabi:rum-without-modulepreload` do `astro.config.mjs`.
 *
 * O ajudante do Vite põe no `<head>` um `<link rel="modulepreload">` para o módulo de cada
 * `import()` e as dependências dele. Os efeitos adiados (`lib/defer-effect.ts`) ficam com ele (o
 * GSAP desce junto com o chunk do efeito); o `rum-client` entra só pelo `import()`.
 */

/** O pedaço do `rum-client` no build do cliente (`_astro/rum-client.<hash>.js`). */
export const RUM_CLIENT_CHUNK = /(^|\/)rum-client\.[\w-]+\.js$/;

/** `build.modulePreload.resolveDependencies` do Vite: nada de preload para o `rum-client`. */
export function preloadDependencies(file: string, deps: string[]): string[] {
  return RUM_CLIENT_CHUNK.test(file) ? [] : deps;
}
