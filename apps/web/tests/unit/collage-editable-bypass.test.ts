import { afterEach, describe, expect, it } from 'vitest';
import {
  COLLAGE_IMAGE_CONFIG,
  ensureCollageControls,
  initCollageEditable,
} from '../../src/components/ui/CollageEditable/collage-editable';

function makePassthroughItem(id: string, config = COLLAGE_IMAGE_CONFIG): HTMLElement {
  const el = document.createElement('div');
  el.className = 'collage-editable collage__polaroid';
  el.dataset.collageEditorItem = id;
  el.dataset.collageConfig = JSON.stringify(config);
  el.dataset.rotation = String(config.rotation?.default ?? 0);
  el.dataset.scale = String(config.scale?.default ?? 1);

  const visual = document.createElement('div');
  visual.className = 'collage-editable__visual';
  visual.innerHTML = '<img alt="" />';
  el.appendChild(visual);

  if (config.drag !== false) {
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'collage-editable__drag-handle';
    handle.dataset.collageDragHandle = 'true';
    handle.setAttribute('aria-label', `Arrastar ${id}`);
    el.appendChild(handle);
  }

  return el;
}

describe('CollageEditable render bypass', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('does not ship editor chrome until ensureCollageControls / init', () => {
    const item = makePassthroughItem('polaroid');
    document.body.appendChild(item);

    expect(item.querySelector('[data-collage-controls]')).toBeNull();

    const controls = ensureCollageControls(item);
    expect(controls.hidden).toBe(true);
    expect(item.querySelector('[data-collage-control="rotation"]')).toBeTruthy();
    expect(item.querySelector('[data-collage-control="scale"]')).toBeTruthy();
    expect(item.querySelector('[data-collage-save]')).toBeTruthy();
  });

  it('init mounts controls and teardown removes them', () => {
    const collage = document.createElement('div');
    collage.className = 'collage';
    const item = makePassthroughItem('main');
    collage.appendChild(item);
    document.body.appendChild(collage);

    expect(item.querySelector('[data-collage-controls]')).toBeNull();

    const dispose = initCollageEditable();
    expect(item.dataset.collageEditorBound).toBe('true');
    expect(item.querySelector('[data-collage-controls]')).toBeTruthy();

    dispose();
    expect(item.dataset.collageEditorBound).toBeUndefined();
    expect(item.querySelector('[data-collage-controls]')).toBeNull();
  });

  it('ensureCollageControls is idempotent', () => {
    const item = makePassthroughItem('g');
    document.body.appendChild(item);

    const first = ensureCollageControls(item);
    const second = ensureCollageControls(item);
    expect(second).toBe(first);
    expect(item.querySelectorAll('[data-collage-controls]')).toHaveLength(1);
  });
});
