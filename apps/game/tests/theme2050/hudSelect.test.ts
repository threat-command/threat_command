// A drag that started on a HUD panel highlighted its text, and the highlight stayed over the next game. In a match nothing on the page is selectable but the fields.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../src/ui/theme2050/hud.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const selectorsWith = (value: string): string => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((m) => new RegExp(`(^|[;\\s])user-select: ${value};`).test(m[2] as string)).map((m) => (m[1] as string).trim()).join(', ');

describe('text selection in a 2050 match', () => {
  it('is off for the whole page in a match and a replay, and not in the menus', () => {
    const off = selectorsWith('none');
    expect(off).toContain(':root[data-game-theme="u2050"]:not([data-shell]) body');
    expect(off).toContain(':root[data-game-theme="u2050"][data-shell="replay"] body');
  });

  it('stays on in text fields', () => {
    expect(selectorsWith('text')).toContain(':is(input, textarea, [contenteditable]:not([contenteditable="false"]))');
  });
});
