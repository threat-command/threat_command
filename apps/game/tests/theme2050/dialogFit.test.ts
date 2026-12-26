// The 2050 Load game dialog must fit the viewport at any size (live QA found "Load" at y=912 under a long list): the panel is capped to the screen, the list well is the one scroll
// container, and the action row sits outside it. Checked on the stylesheet and on the built DOM, so moving the footer into the scrolling part, or dropping the cap, fails by name.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { SavesScreen } from '../../src/ui/theme2050/screens/saves';
import type { SavesPort } from '../../src/ui/theme2050/screens/saves';
import { installFakeDom } from './fakeDom';
import type { FakeElement } from './fakeDom';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../src/ui/theme2050/shell.css'), 'utf8').replace(/\n/g, ' ');
const rule = (sel: string): string => {
  const m = css.match(new RegExp(`(?:^|[}/])\\s*${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`));
  if (m === null) throw new Error(`no rule for ${sel}`);
  return m[1] as string;
};
const inside = (e: FakeElement, root: FakeElement): boolean => { for (let p: FakeElement | null = e; p !== null; p = p.parent) if (p === root) return true; return false; };

describe('the saves dialog fits the viewport', () => {
  const dom = installFakeDom();
  afterAll(() => dom.restore());

  it('the panel is capped to the screen and its list row can shrink', () => {
    expect(rule('.sh-saves__panel')).toMatch(/max-height: calc\(100% - \d+px\)/);
    expect(rule('.sh-saves__panel')).toMatch(/grid-template-rows: auto auto minmax\(0, 1fr\) auto/);
  });

  it('the list well is the scroll container and forces no minimum height', () => {
    expect(rule('.sh-saves__well')).toMatch(/overflow-y: auto/);
    expect(rule('.sh-saves__well')).toMatch(/min-height: 0;/);
  });

  it('the overlay is a flex box, so the panel max-height resolves against the screen (a grid with an auto row does not cap it)', () => {
    expect(rule('.sh-saves')).toMatch(/display: flex/);
    expect(rule('.sh-score')).toMatch(/display: flex/);
  });

  it('the action row (Load and the rest) sits outside the scrolling well', () => {
    const screen = new SavesScreen({} as unknown as SavesPort);
    const el = screen.el as unknown as FakeElement;
    const well = el.querySelector('.sh-saves__well') as FakeElement;
    const foot = el.querySelector('.sh-saves__foot') as FakeElement;
    const load = el.querySelector('[data-act="saves-load"]') as FakeElement;
    const list = el.querySelector('.sh-saves__list') as FakeElement;
    expect(well).toBeTruthy();
    expect(load).toBeTruthy();
    expect(inside(load, foot)).toBe(true);
    expect(inside(foot, well)).toBe(false);
    expect(inside(load, well)).toBe(false);
    expect(inside(list, well)).toBe(true);
  });
});
