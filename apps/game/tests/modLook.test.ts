// The mod app's colours per game (docs/plans/mod-app.md 6 and Q1; solar.io, 2026-10-23: "update the 2050 version to orange highlights"). mod.css keeps every accent in a few role
// tokens on :root (Forge's amber and cyan, which Zero Hour keeps) and gives 2050 the game's signal orange under [data-game="2050"]. This reads the stylesheet and checks what
// that means: each role is declared once, 2050 sets every one, no Forge accent colour is written anywhere else (so none can leak into 2050), and the 2050 values pass WCAG
// contrast on the app's own surfaces (worked out here, not by the code). The browser screenshots are the proof it looks right; this guards the values.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { faviconHref } from '../src/mod/ui/gameLook';

const modDir = fileURLToPath(new URL('../src/mod/', import.meta.url));
const css = readFileSync(join(modDir, 'mod.css'), 'utf8');

/** The declarations of the first rule whose selector is exactly `selector`. */
function block(selector: string): string {
  const i = css.indexOf(`\n${selector} {`);
  if (i < 0) throw new Error(`no rule ${selector}`);
  const open = css.indexOf('{', i);
  return css.slice(open + 1, css.indexOf('\n}', open));
}
const ROOT = block(':root');
const TINTS = block(':root, [data-game]');
const U2050 = block('[data-game="2050"]');

/** The values a block gives a custom property (every declaration of it). */
const declared = (text: string, name: string): string[] => [...text.matchAll(new RegExp(`(?:^|[\\s;{])${name}\\s*:\\s*([^;]+);`, 'g'))].map((m) => (m[1] as string).trim());

const ROLES = ['--md-accent', '--md-accent-b', '--md-accent-hi', '--md-accent-ink', '--md-control', '--md-control-hi', '--md-control-ink', '--md-control-line',
  '--md-select', '--md-select-ink', '--md-select-row', '--md-select-muted', '--md-warn'];

const luminance = (hex: string): number => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);
};
const contrast = (a: string, b: string): number => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
/** `fg` at `alpha` over `bg`, as the tints draw it. */
const over = (fg: string, alpha: number, bg: string): string => `#${[1, 3, 5].map((i) => Math.round(parseInt(fg.slice(i, i + 2), 16) * alpha + parseInt(bg.slice(i, i + 2), 16) * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
const hexOf = (text: string, name: string): string => {
  const v = declared(text, name)[0];
  if (v === undefined || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`${name} is not a hex colour: ${v}`);
  return v;
};

describe('the mod app\'s role colours', () => {
  it('declares each role colour exactly once in :root (a second declaration silently wins: the button size once took --md-control\'s place)', () => {
    for (const name of ROLES) expect(declared(ROOT, name), name).toHaveLength(1);
  });

  it('Zero Hour keeps Forge\'s colours', () => {
    expect(ROLES.map((n) => [n, hexOf(ROOT, n)])).toEqual([
      ['--md-accent', '#e6b34d'], ['--md-accent-b', '#c98a2e'], ['--md-accent-hi', '#edc062'], ['--md-accent-ink', '#12161c'],
      ['--md-control', '#4fd1e0'], ['--md-control-hi', '#6ddbe8'], ['--md-control-ink', '#0c1418'], ['--md-control-line', '#3a6f78'],
      ['--md-select', '#4fd1e0'], ['--md-select-ink', '#0c1418'], ['--md-select-row', '#102026'], ['--md-select-muted', '#8ca6ac'], ['--md-warn', '#e6b34d'],
    ]);
  });

  it('2050 sets every role colour, to the game\'s signal orange for the accent and the controls', () => {
    for (const name of ROLES) expect(declared(U2050, name), name).toHaveLength(1);
    expect(hexOf(U2050, '--md-accent')).toBe('#ff8a1f');
    expect(hexOf(U2050, '--md-control')).toBe('#ff8a1f');
    expect(hexOf(U2050, '--md-accent-hi')).toBe('#ffa24d');
  });

  it('every tint is mixed from a role colour, on each element that names a game', () => {
    const tints = [...TINTS.matchAll(/(--md-(?:accent|control|select|warn)-\d+)\s*:\s*([^;]+);/g)];
    expect(tints.length).toBeGreaterThanOrEqual(20);
    for (const [, name, value] of tints) expect(value, name).toMatch(/^color-mix\(in srgb, var\(--md-(accent|control|select|warn)\) [\d.]+%, transparent\)$/);
  });

  it('writes no Forge accent colour outside the token blocks, so nothing amber or cyan can reach 2050', () => {
    const rest = css.replace(ROOT, '').replace(TINTS, '').replace(U2050, '');
    const forge = /#e6b34d|#c98a2e|#edc062|#4fd1e0|#6ddbe8|#3a6f78|#8ca6ac|#102026|230,\s*179,\s*77|79,\s*209,\s*224|--md-amber|--md-cyan/gi;
    expect(rest.match(forge)).toBeNull();
    for (const file of ['screens/history.ts', 'screens/favorites.ts', 'ui/toolbar.ts']) expect(readFileSync(join(modDir, file), 'utf8').match(forge), file).toBeNull();
  });
});

describe('2050\'s contrast on the app\'s surfaces (WCAG AA, 4.5:1 for text)', () => {
  const surfaces = ['--md-app-bg', '--md-panel', '--md-card', '--md-toolbar', '--md-grid-header', '--md-button', '--md-popover', '--md-input'].map((n) => hexOf(ROOT, n));
  const orange = hexOf(U2050, '--md-accent');

  it('orange text on every surface, and on a modified cell\'s tint', () => {
    for (const s of surfaces) expect(contrast(orange, s), s).toBeGreaterThanOrEqual(4.5);
    expect(contrast(orange, over(orange, 0.09, hexOf(ROOT, '--md-app-bg')))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(orange, over(orange, 0.13, hexOf(ROOT, '--md-panel')))).toBeGreaterThanOrEqual(4.5);
  });

  it('the ink on an orange button, at rest and on hover', () => {
    expect(contrast(hexOf(U2050, '--md-accent-ink'), orange)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hexOf(U2050, '--md-accent-ink'), hexOf(U2050, '--md-accent-hi'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hexOf(U2050, '--md-control-ink'), hexOf(U2050, '--md-control'))).toBeGreaterThanOrEqual(4.5);
  });

  it('the neutral selection: the tick on its box, its count and its quiet text', () => {
    expect(contrast(hexOf(U2050, '--md-select-ink'), hexOf(U2050, '--md-select'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hexOf(U2050, '--md-select'), hexOf(ROOT, '--md-panel'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hexOf(U2050, '--md-select-muted'), hexOf(ROOT, '--md-panel'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hexOf(ROOT, '--md-text-row'), hexOf(U2050, '--md-select-row'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the tab icon', () => {
  it('draws the M in the game\'s accent tile', () => {
    const href = faviconHref('#ff8a1f', '#1c1005');
    expect(href.startsWith('data:image/svg+xml,')).toBe(true);
    const svg = decodeURIComponent(href.slice('data:image/svg+xml,'.length));
    expect(svg).toContain(`<rect width='16' height='16' rx='3' fill='#ff8a1f'/>`);
    expect(svg).toContain(`stroke='#1c1005'`);
  });
});
