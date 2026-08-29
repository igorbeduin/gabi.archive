import { afterEach, describe, expect, it } from 'vitest';
import {
  applyHomeSection,
  initHomeSections,
  readHomeSection,
} from '../../src/components/pages-content/Home/components/HomeSection/home-section';
import { HOME_COLLAGE_STORAGE_KEY } from '../../src/components/ui/CollageEditable/collage-home-persist';

function mountSection(id: 'stage' | 'hint' | 'nav') {
  const home = document.createElement('div');
  home.id = 'home-container';
  home.dataset.debugActive = 'true';

  const section = document.createElement('section');
  section.className = `home-section home-section--${id}`;
  section.dataset.homeSection = id;
  section.style.setProperty('--home-section-y', '0px');
  section.style.setProperty('--home-section-bg', '#ffc6f8');
  section.style.height = id === 'stage' ? '640px' : '56px';
  if (id === 'stage') {
    section.style.width = '1280px';
  }

  const drag = document.createElement('button');
  drag.type = 'button';
  drag.dataset.homeSectionDrag = '';
  drag.setAttribute('aria-label', `Mover seção ${id}`);

  const yInput = document.createElement('input');
  yInput.type = 'number';
  yInput.dataset.homeSectionY = '';
  yInput.value = '0';

  const heightInput = document.createElement('input');
  heightInput.type = 'number';
  heightInput.dataset.homeSectionHeight = '';
  heightInput.value = id === 'stage' ? '640' : '56';

  const bgInput = document.createElement('input');
  bgInput.type = 'color';
  bgInput.dataset.homeSectionBg = '';
  bgInput.value = '#ffc6f8';

  section.append(drag, yInput, heightInput, bgInput);
  if (id === 'stage') {
    const widthInput = document.createElement('input');
    widthInput.type = 'number';
    widthInput.dataset.homeSectionWidth = '';
    widthInput.value = '1280';
    section.appendChild(widthInput);
  }

  home.appendChild(section);
  document.body.appendChild(home);
  return { home, section, drag };
}

describe('Home sections (Y-only layout)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('applies y, height, width and contrast background', () => {
    const { section } = mountSection('stage');
    applyHomeSection(section, {
      id: 'stage',
      y: 24,
      height: 480,
      width: 1000,
      background: '#00ffaa',
    });
    const read = readHomeSection(section);
    expect(read).toMatchObject({
      id: 'stage',
      y: 24,
      height: 480,
      width: 1000,
      background: '#00ffaa',
    });
    expect(section.style.getPropertyValue('--home-section-y')).toBe('24px');
    expect(section.style.height).toBe('480px');
    expect(section.style.width).toBe('1000px');
  });

  it('drags only on Y and ignores horizontal pointer delta', () => {
    const { section, drag } = mountSection('hint');
    initHomeSections(document);

    drag.dispatchEvent(
      new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerId: 1,
        clientX: 40,
        clientY: 40,
      })
    );
    window.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        clientX: 400,
        clientY: 90,
      })
    );
    window.dispatchEvent(
      new PointerEvent('pointerup', {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
        clientX: 400,
        clientY: 90,
      })
    );

    const read = readHomeSection(section);
    expect(read?.y).toBe(50);
    expect(section.style.left).toBe('');
    expect(JSON.parse(localStorage.getItem(HOME_COLLAGE_STORAGE_KEY) ?? '{}').sections.hint.y).toBe(
      50
    );
  });
});
