import { describe, expect, it } from 'vitest';

describe('Sanity Check', () => {
    it('should confirm that the test environment works', () => {
        expect(1 + 1).toBe(2);
    });

    it('should have access to the jsdom environment', () => {
        const el = document.createElement('div');
        el.textContent = 'gabi.archive';
        document.body.appendChild(el);

        expect(document.querySelector('div')?.textContent).toBe('gabi.archive');
    });
});
