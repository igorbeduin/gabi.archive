/**
 * GSAP sob demanda (#550) para os componentes persistentes (`NavMenu`, `GlobalBackgroundMedia`):
 * o pacote só é baixado quando um efeito que o usa começa (o menu abre, o fundo de hover aparece),
 * não na carga de toda página.
 *
 * `loadedGsap()` devolve o GSAP já carregado, para o caminho de sempre seguir síncrono depois da
 * primeira vez (a ordem dos eventos de hover importa, ADR 003). Um `import()` que falha (rede)
 * libera a próxima tentativa.
 */
import type { gsap as GsapInstance } from 'gsap';

export type Gsap = typeof GsapInstance;

/** Carregador com cache: um `import()` por vez; o que falha libera a próxima tentativa. */
export function createGsapLoader(importGsap: () => Promise<{ gsap: Gsap }>) {
  let loaded: Gsap | null = null;
  let loading: Promise<Gsap> | null = null;
  return {
    load(): Promise<Gsap> {
      loading ??= importGsap().then(
        (module) => {
          loaded = module.gsap;
          return module.gsap;
        },
        (error: unknown) => {
          loading = null;
          throw error;
        }
      );
      return loading;
    },
    loaded(): Gsap | null {
      return loaded;
    },
  };
}

const loader = createGsapLoader(() => import('gsap'));

export const loadGsap = loader.load;
export const loadedGsap = loader.loaded;
