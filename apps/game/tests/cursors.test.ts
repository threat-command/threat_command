// The command cursors: every kind the model can ask for has art, the style sheet names each one, and the attribute follows the kind.
import { describe, expect, it } from 'vitest';
import type { CursorKind } from '@threat-command/client/input/mouse';
import { CURSOR_KINDS, cursorCss, cursorSvg, cursorUrl, setCursor } from '../src/input/cursors';

const ALL: CursorKind[] = ['arrow', 'select', 'move', 'attack', 'attackMove', 'guard', 'enter', 'capture', 'dock', 'repair', 'salvage', 'rally', 'cannot'];

describe('cursor art', () => {
  it('every kind but the browser arrow has art, as well-formed SVG of the cursor size', () => {
    expect([...CURSOR_KINDS].sort()).toEqual(ALL.filter((k) => k !== 'arrow').sort());
    for (const k of CURSOR_KINDS) {
      const svg = cursorSvg(k);
      expect(svg.startsWith('<svg ')).toBe(true);
      expect(svg).toContain('width="32" height="32"');
      expect(svg.endsWith('</svg>')).toBe(true);
    }
  });

  it('the art differs per kind (no two cursors are the same picture)', () => {
    expect(new Set(CURSOR_KINDS.map((k) => cursorSvg(k))).size).toBe(CURSOR_KINDS.length);
  });

  it('the style sheet has one rule per cursor, with a data URI that carries no raw quote or hash, and a keyword fallback', () => {
    const css = cursorCss();
    for (const k of CURSOR_KINDS) {
      expect(css).toContain(`html[data-cursor="${k}"] #scene`);
      const url = cursorUrl(k);
      expect(url.startsWith('url("data:image/svg+xml,%3Csvg')).toBe(true);
      expect(url.slice('url("'.length, url.lastIndexOf('"'))).not.toMatch(/["#<>]/);
    }
    expect(css.split('\n')).toHaveLength(CURSOR_KINDS.length);
    expect(css).toMatch(/16 16, [a-z-]+; \}/);
  });
});

describe('setCursor', () => {
  const root = (): HTMLElement => ({ dataset: {} as DOMStringMap }) as unknown as HTMLElement;
  it('names the kind on the root, and the arrow takes the attribute off', () => {
    const r = root();
    setCursor('attack', r);
    expect(r.dataset.cursor).toBe('attack');
    setCursor('move', r);
    expect(r.dataset.cursor).toBe('move');
    setCursor('arrow', r);
    expect('cursor' in r.dataset).toBe(false);
  });
});
