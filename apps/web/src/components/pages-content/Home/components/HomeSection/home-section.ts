/**
 * Home layout sections — Y-only drag, box size, contrast background.
 * Separate from sticker CollageEditable (free x/y inside the collage stage).
 */

import {
  HOME_COLLAGE_STORAGE_KEY,
  HOME_SECTION_DEFAULTS,
  type HomeSectionId,
  type HomeSectionRecord,
  mergeAndWriteHomeSections,
  readHomeCollagePersist,
} from '@ui/CollageEditable/collage-home-persist';
import { HOME_SECTIONS_CHANGE_EVENT, homeScaleOf } from './home-fit';

const boundCleanups = new WeakMap<HTMLElement, () => void>();

function round(n: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(n * factor) / factor;
}

function isHomeSectionId(value: string | undefined): value is HomeSectionId {
  return value === 'stage' || value === 'hint' || value === 'nav';
}

export function sectionIdOf(el: HTMLElement): HomeSectionId | null {
  const id = el.dataset.homeSection;
  return isHomeSectionId(id) ? id : null;
}

export function readHomeSection(el: HTMLElement): HomeSectionRecord | null {
  const id = sectionIdOf(el);
  if (!id) {
    return null;
  }
  const fallback = HOME_SECTION_DEFAULTS[id];
  const y = Number(el.style.getPropertyValue('--home-section-y').replace('px', ''));
  const height = Number.parseFloat(el.style.height);
  const widthRaw = Number.parseFloat(el.style.width);
  const background = el.style.getPropertyValue('--home-section-bg').trim() || fallback.background;
  return {
    id,
    y: Number.isFinite(y) ? y : fallback.y,
    height: Number.isFinite(height) && height > 0 ? height : fallback.height,
    background,
    ...(id === 'stage'
      ? { width: Number.isFinite(widthRaw) && widthRaw > 0 ? widthRaw : fallback.width }
      : {}),
  };
}

export function applyHomeSection(el: HTMLElement, record: HomeSectionRecord): void {
  el.style.setProperty('--home-section-y', `${round(record.y)}px`);
  el.style.setProperty('--home-section-bg', record.background);
  el.style.height = `${round(record.height)}px`;
  if (record.id === 'stage') {
    const width = record.width ?? HOME_SECTION_DEFAULTS.stage.width;
    el.style.width = `${round(width ?? 1920)}px`;
  }

  const yInput = el.querySelector<HTMLInputElement>('[data-home-section-y]');
  const heightInput = el.querySelector<HTMLInputElement>('[data-home-section-height]');
  const widthInput = el.querySelector<HTMLInputElement>('[data-home-section-width]');
  const bgInput = el.querySelector<HTMLInputElement>('[data-home-section-bg]');
  if (yInput) {
    yInput.value = String(round(record.y));
  }
  if (heightInput) {
    heightInput.value = String(round(record.height));
  }
  if (widthInput && record.width != null) {
    widthInput.value = String(round(record.width));
  }
  // O palco usa a cor do About em tempo de execução (`var(--nav-about)`, #748), que o seletor de
  // cor não aceita: ele só recebe hex.
  if (bgInput && record.background.startsWith('#')) {
    bgInput.value = record.background;
  }
}

function persistSection(el: HTMLElement): void {
  const record = readHomeSection(el);
  if (!record) {
    return;
  }
  mergeAndWriteHomeSections(HOME_COLLAGE_STORAGE_KEY, [record]);
  // A escala da Home (#330) depende da caixa das seções: reajusta só no fim do gesto.
  el.dispatchEvent(new CustomEvent(HOME_SECTIONS_CHANGE_EVENT, { bubbles: true }));
}

function bindSection(el: HTMLElement): void {
  if (el.dataset.homeSectionBound === 'true') {
    return;
  }
  el.dataset.homeSectionBound = 'true';

  const ac = new AbortController();
  const { signal } = ac;
  const dragHandle = el.querySelector<HTMLElement>('[data-home-section-drag]');
  const resizeHandle = el.querySelector<HTMLElement>('[data-home-section-resize]');
  const yInput = el.querySelector<HTMLInputElement>('[data-home-section-y]');
  const heightInput = el.querySelector<HTMLInputElement>('[data-home-section-height]');
  const widthInput = el.querySelector<HTMLInputElement>('[data-home-section-width]');
  const bgInput = el.querySelector<HTMLInputElement>('[data-home-section-bg]');

  yInput?.addEventListener(
    'change',
    () => {
      const current = readHomeSection(el);
      if (!current) {
        return;
      }
      current.y = Number(yInput.value);
      applyHomeSection(el, current);
      persistSection(el);
    },
    { signal }
  );

  heightInput?.addEventListener(
    'change',
    () => {
      const current = readHomeSection(el);
      if (!current) {
        return;
      }
      current.height = Math.max(24, Number(heightInput.value));
      applyHomeSection(el, current);
      persistSection(el);
    },
    { signal }
  );

  widthInput?.addEventListener(
    'change',
    () => {
      const current = readHomeSection(el);
      if (current?.id !== 'stage') {
        return;
      }
      current.width = Math.max(200, Number(widthInput.value));
      applyHomeSection(el, current);
      persistSection(el);
    },
    { signal }
  );

  bgInput?.addEventListener(
    'input',
    () => {
      const current = readHomeSection(el);
      if (!current) {
        return;
      }
      current.background = bgInput.value;
      applyHomeSection(el, current);
      persistSection(el);
    },
    { signal }
  );

  if (dragHandle) {
    let dragging = false;
    let pointerId: number | null = null;
    let startY = 0;
    let originY = 0;
    let scale = 1;

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) {
        return;
      }
      event.preventDefault();
      const current = readHomeSection(el);
      if (!current) {
        return;
      }
      // Y-only: ignore clientX so the section stays on the flex column axis.
      current.y = round(originY + (event.clientY - startY) / scale);
      applyHomeSection(el, current);
    };

    const endDrag = (event: PointerEvent) => {
      if (!dragging || event.pointerId !== pointerId) {
        return;
      }
      dragging = false;
      pointerId = null;
      el.classList.remove('is-section-dragging');
      try {
        dragHandle.releasePointerCapture(event.pointerId);
      } catch {
        // jsdom / captura perdida
      }
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      persistSection(el);
    };

    dragHandle.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) {
          return;
        }
        const home = el.closest('#home-container');
        if (home?.getAttribute('data-debug-active') !== 'true') {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const current = readHomeSection(el);
        if (!current) {
          return;
        }
        dragging = true;
        pointerId = event.pointerId;
        startY = event.clientY;
        originY = current.y;
        scale = homeScaleOf(el);
        el.classList.add('is-section-dragging');
        // Com a captura, a mão fechada segue o ponteiro mesmo fora da alça (#544).
        try {
          dragHandle.setPointerCapture(event.pointerId);
        } catch {
          // jsdom / captura perdida
        }
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', endDrag);
        window.addEventListener('pointercancel', endDrag);
      },
      { signal }
    );
  }

  if (resizeHandle) {
    let resizing = false;
    let pointerId: number | null = null;
    let startY = 0;
    let originHeight = 0;
    let scale = 1;

    const onPointerMove = (event: PointerEvent) => {
      if (!resizing || event.pointerId !== pointerId) {
        return;
      }
      event.preventDefault();
      const current = readHomeSection(el);
      if (!current) {
        return;
      }
      current.height = Math.max(24, round(originHeight + (event.clientY - startY) / scale));
      applyHomeSection(el, current);
    };

    const endResize = (event: PointerEvent) => {
      if (!resizing || event.pointerId !== pointerId) {
        return;
      }
      resizing = false;
      pointerId = null;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endResize);
      window.removeEventListener('pointercancel', endResize);
      persistSection(el);
    };

    resizeHandle.addEventListener(
      'pointerdown',
      (event) => {
        if (event.button !== 0) {
          return;
        }
        const home = el.closest('#home-container');
        if (home?.getAttribute('data-debug-active') !== 'true') {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        const current = readHomeSection(el);
        if (!current) {
          return;
        }
        resizing = true;
        pointerId = event.pointerId;
        startY = event.clientY;
        originHeight = current.height;
        scale = homeScaleOf(el);
        window.addEventListener('pointermove', onPointerMove);
        window.addEventListener('pointerup', endResize);
        window.addEventListener('pointercancel', endResize);
      },
      { signal }
    );
  }

  boundCleanups.set(el, () => {
    ac.abort();
    delete el.dataset.homeSectionBound;
    el.classList.remove('is-section-dragging');
  });
}

export function loadHomeSectionLayout(
  root: ParentNode = document,
  key: string = HOME_COLLAGE_STORAGE_KEY
): boolean {
  const sections = [...root.querySelectorAll<HTMLElement>('[data-home-section]')];
  if (sections.length === 0) {
    return false;
  }
  const stored = readHomeCollagePersist(key);
  for (const el of sections) {
    const id = sectionIdOf(el);
    if (!id) {
      continue;
    }
    applyHomeSection(el, stored?.sections?.[id] ?? HOME_SECTION_DEFAULTS[id]);
  }
  return true;
}

export function initHomeSections(root: ParentNode = document): () => void {
  const sections = [...root.querySelectorAll<HTMLElement>('[data-home-section]')];
  loadHomeSectionLayout(root);
  for (const el of sections) {
    bindSection(el);
  }
  return () => {
    for (const el of sections) {
      boundCleanups.get(el)?.();
      boundCleanups.delete(el);
    }
  };
}

export { HOME_SECTION_DEFAULTS };
