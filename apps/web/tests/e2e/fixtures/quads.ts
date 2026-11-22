import type { Page } from '@playwright/test';

/**
 * Quadriláteros de elementos girados na tela (#627). O `getBoundingClientRect` de um elemento girado
 * é o retângulo que o contém, maior que ele: dois blocos girados lado a lado "se cruzam" sem se
 * tocar. Aqui cada canto sai da caixa sem `transform` (a do layout) e passa pela matriz do
 * `transform` computado de cada ancestral girado, em volta do `transform-origin` dele, do mais
 * interno ao mais externo. Só transformações 2D (`transform`), como as do site.
 */

export type Point = [number, number];
export type Quad = Point[];

type QuadsApi = {
  /** A caixa de borda do elemento; com `height`, uma faixa dessa altura centrada nela. */
  elementQuad(el: Element, height?: number): Quad;
  /**
   * O retângulo do texto visível do elemento (todas as linhas), sem o texto oculto de propósito
   * (`.visually-hidden`, `aria-hidden`): o aviso "abre em nova aba" de um link quebra palavra por
   * palavra numa caixa de 1 px e esticaria o retângulo.
   */
  textQuad(el: Element): Quad | null;
};

declare global {
  interface Window {
    __gabiQuads?: QuadsApi;
  }
}

/** Põe `window.__gabiQuads` na página (de novo a cada navegação). */
export async function installQuads(page: Page): Promise<void> {
  await page.evaluate(() => {
    type Pt = [number, number];
    const transformed = (el: Element): HTMLElement[] => {
      const chain: HTMLElement[] = [];
      for (let node: Element | null = el; node && node !== document.documentElement; ) {
        if (getComputedStyle(node).transform !== 'none') {
          chain.push(node as HTMLElement);
        }
        node = node.parentElement;
      }
      return chain;
    };
    /** Lê pontos do layout com os `transform` desligados e os leva para a tela. */
    const measure = (el: Element, read: () => Pt[] | null): Pt[] | null => {
      const chain = transformed(el);
      const matrices = chain.map((node) => new DOMMatrix(getComputedStyle(node).transform));
      const origins = chain.map((node) =>
        getComputedStyle(node).transformOrigin.split(' ').map(Number.parseFloat)
      );
      const saved = chain.map((node) => [
        node.style.getPropertyValue('transform'),
        node.style.getPropertyPriority('transform'),
        node.style.getPropertyValue('transition'),
        node.style.getPropertyPriority('transition'),
      ]);
      for (const node of chain) {
        node.style.setProperty('transition', 'none', 'important');
        node.style.setProperty('transform', 'none', 'important');
      }
      const boxes = chain.map((node) => node.getBoundingClientRect());
      const points = read();
      chain.forEach((node, i) => {
        const [transform, transformPriority] = saved[i];
        if (transform) {
          node.style.setProperty('transform', transform, transformPriority);
        } else {
          node.style.removeProperty('transform');
        }
      });
      // Aplica o `transform` de volta com a transição ainda desligada: nada anima.
      for (const node of chain) {
        getComputedStyle(node).transform;
      }
      chain.forEach((node, i) => {
        const [, , transition, transitionPriority] = saved[i];
        if (transition) {
          node.style.setProperty('transition', transition, transitionPriority);
        } else {
          node.style.removeProperty('transition');
        }
      });
      if (!points) {
        return null;
      }
      return points.map(([x, y]) => {
        let point: Pt = [x, y];
        chain.forEach((_, i) => {
          const ox = boxes[i].left + origins[i][0];
          const oy = boxes[i].top + origins[i][1];
          const p = matrices[i].transformPoint(new DOMPoint(point[0] - ox, point[1] - oy));
          point = [ox + p.x, oy + p.y];
        });
        return point;
      });
    };
    const corners = (left: number, top: number, right: number, bottom: number): Pt[] => [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ];
    window.__gabiQuads = {
      elementQuad(el, height) {
        return measure(el, () => {
          const box = el.getBoundingClientRect();
          if (height === undefined) {
            return corners(box.left, box.top, box.right, box.bottom);
          }
          const middle = box.top + box.height / 2;
          return corners(box.left, middle - height / 2, box.right, middle + height / 2);
        }) as Pt[];
      },
      textQuad(el) {
        return measure(el, () => {
          const rects: DOMRect[] = [];
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement?.closest('.visually-hidden, [aria-hidden="true"]')) {
              continue;
            }
            const range = document.createRange();
            range.selectNodeContents(node);
            rects.push(...[...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0));
          }
          if (rects.length === 0) {
            return null;
          }
          return corners(
            Math.min(...rects.map((r) => r.left)),
            Math.min(...rects.map((r) => r.top)),
            Math.max(...rects.map((r) => r.right)),
            Math.max(...rects.map((r) => r.bottom))
          );
        });
      },
    };
  });
}

/**
 * Dois quadriláteros convexos se sobrepõem mais que `tolerance` px? Teste do eixo separador: em
 * algum lado de um dos dois, as projeções se cruzam no máximo `tolerance` px.
 */
export function quadsOverlap(a: Quad, b: Quad, tolerance = 0): boolean {
  for (const quad of [a, b]) {
    for (let i = 0; i < quad.length; i++) {
      const [x1, y1] = quad[i];
      const [x2, y2] = quad[(i + 1) % quad.length];
      const length = Math.hypot(x2 - x1, y2 - y1);
      if (length === 0) {
        continue;
      }
      const axis: Point = [(y1 - y2) / length, (x2 - x1) / length];
      const project = (points: Quad) => points.map(([x, y]) => x * axis[0] + y * axis[1]);
      const pa = project(a);
      const pb = project(b);
      const overlap =
        Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
      if (overlap <= tolerance) {
        return false;
      }
    }
  }
  return true;
}
