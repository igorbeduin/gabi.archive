import { isHomePath } from './i18n';

/**
 * Controle persistido do canto que some na Home (o "voltar" e a casinha, #539, #707): liga a
 * classe de escondido pela rota, agora e a cada troca. Também no `astro:after-swap` (#704): a URL
 * nova já vale ali, e o `astro:page-load` só sai depois de os scripts da página nova carregarem.
 * Idempotente: rodar nos dois não muda nada. Chame uma vez só, no script do componente persistido.
 */
export function hideOnHome(el: HTMLElement, hiddenClass: string): void {
  const sync = () => {
    el.classList.toggle(hiddenClass, isHomePath(window.location.pathname));
  };
  sync();
  document.addEventListener('astro:after-swap', sync);
  document.addEventListener('astro:page-load', sync);
}
