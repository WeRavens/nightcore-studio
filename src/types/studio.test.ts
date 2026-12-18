import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { DEFAULT_EQ_FREQUENCIES } from './studio';

describe('studio canonical types and theme', () => {
  it('defines exact 5-band EQ center frequencies', () => {
    expect(DEFAULT_EQ_FREQUENCIES).toEqual([60, 250, 1000, 4000, 12000]);
  });

  it('uses Deep Black / Dark Navy / Electric Blue / Cyan without purple', () => {
    const css = readFileSync('src/index.css', 'utf8');
    expect(css).toContain('#050811');
    expect(css).toContain('#0B1222');
    expect(css).toContain('#2563EB');
    expect(css).toContain('#06B6D4');
    expect(css.toLowerCase()).not.toMatch(/#(a855f7|9333ea|7e22ce|8b5cf6)/);
  });
});
