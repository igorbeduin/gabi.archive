/**
 * Giro do chaveiro-estrela no scroll da Home, com as estrelinhas da trilha de pixels.
 *
 * Saiu do `<script>` do `StarKeychain` na #550: o componente só agenda (`deferEffect`), e este
 * módulo, com o GSAP, chega depois da primeira pintura ou no primeiro gesto. Até lá o chaveiro fica
 * parado, que é o estado do CSS.
 */
import { gsap } from 'gsap';
import { getPixelTrail, PIXEL_TRAIL_SCROLL_BURST } from '../../../../../lib/pixel-trail';
import { SCROLL_OBSERVER_EVENTS } from '../../../../ui/ScrollObserver/scroll-observer';

const ROTATION_DEG = 18;

/** Liga o giro do chaveiro da página atual; devolve o `dispose` do `astro:before-swap`. */
export function bindStarKeychainScroll(): () => void {
  const chaveiro = document.querySelector<HTMLElement>('[data-home-chaveiro]');
  const observer = chaveiro?.closest<HTMLElement>('[data-scroll-observer]');
  if (!chaveiro || !observer) {
    return () => undefined;
  }

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let isUp = false;
  let isDown = false;

  const emitFromChaveiro = (up: boolean, down: boolean) => {
    const trail = getPixelTrail();
    if (!trail) {
      return;
    }
    const biasX = up ? 1 : down ? -1 : 0;
    trail.emitFromElement(chaveiro, {
      mode: PIXEL_TRAIL_SCROLL_BURST.mode,
      count: PIXEL_TRAIL_SCROLL_BURST.count,
      biasX,
    });
  };

  const syncRotation = (up: boolean, down: boolean, emit = true) => {
    const rotation = up ? ROTATION_DEG : down ? -ROTATION_DEG : 0;
    const tween = {
      rotation,
      transformOrigin: '50% 0%',
    } as const;

    gsap.killTweensOf(chaveiro);
    if (prefersReduced) {
      gsap.set(chaveiro, tween);
      return;
    }
    gsap.to(chaveiro, {
      ...tween,
      duration: 0.3,
      ease: 'power2.out',
      overwrite: true,
    });
    if (emit) {
      emitFromChaveiro(up, down);
    }
  };

  const setDirection = (up: boolean, down: boolean, emit = true) => {
    const changed = up !== isUp || down !== isDown;
    isUp = up;
    isDown = down;
    if (changed) {
      syncRotation(up, down, emit);
    }
  };

  const onScrollUp = () => setDirection(true, false);
  const onScrollDown = () => setDirection(false, true);
  const onIdle = () => setDirection(false, false, false);

  observer.addEventListener(SCROLL_OBSERVER_EVENTS.up, onScrollUp);
  observer.addEventListener(SCROLL_OBSERVER_EVENTS.down, onScrollDown);
  observer.addEventListener(SCROLL_OBSERVER_EVENTS.idle, onIdle);

  syncRotation(false, false, false);
  // Marca para os testes saberem que o giro está ligado (#550).
  chaveiro.dataset.keychainBound = 'true';

  return () => {
    observer.removeEventListener(SCROLL_OBSERVER_EVENTS.up, onScrollUp);
    observer.removeEventListener(SCROLL_OBSERVER_EVENTS.down, onScrollDown);
    observer.removeEventListener(SCROLL_OBSERVER_EVENTS.idle, onIdle);
    gsap.killTweensOf(chaveiro);
    gsap.set(chaveiro, { clearProps: 'transform' });
    chaveiro.removeAttribute('data-keychain-bound');
  };
}
