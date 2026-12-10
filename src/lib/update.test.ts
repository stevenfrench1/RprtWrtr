import { describe, expect, it } from 'vitest';
import { bundleOf } from './update';

describe('a newer version going live', () => {
  it('reads the main script’s name from the page and from a script address', () => {
    const html = '<script type="module" crossorigin src="./assets/index-CtT36jrA.js"></script>\n<link rel="stylesheet" crossorigin href="./assets/index-DtKk4xiw.css">';
    expect(bundleOf(html)).toBe('index-CtT36jrA.js');
    expect(bundleOf('https://rprtwrtr.netlify.app/assets/index-CtT36jrA.js')).toBe('index-CtT36jrA.js');
    // The development server has no built script, so nothing is compared.
    expect(bundleOf('http://localhost:5173/src/main.tsx')).toBeNull();
  });
});
