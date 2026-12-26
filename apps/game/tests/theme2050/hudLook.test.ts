// solar.io's HUD notes of 2026-10-21 for the 2050 bar: "missing lines to separate the components". The bar is CSS, so this reads the theme's values and the bar's rules and checks
// what they mean: every plate has an edge that stands out from the plate (WCAG contrast, worked out here, not by the code), and each plate's parts are divided by a rule.
// The browser screenshots are the proof that it looks right; this guards the values against a quiet revert.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = fileURLToPath(new URL('../../src/ui/theme2050/', import.meta.url));
const theme = readFileSync(join(dir, 'theme.css'), 'utf8');
const hud = readFileSync(join(dir, 'hud.css'), 'utf8');

/** A custom property's hex value in theme.css. */
const token = (name: string): string => {
  const m = new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})\\s*;`).exec(theme);
  if (m === null) throw new Error(`${name} is not a hex colour in theme.css`);
  return m[1] as string;
};
const luminance = (hex: string): number => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);
};
const contrast = (a: string, b: string): number => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
/** The declarations of the rule whose selector list contains `selector`. */
const rule = (selector: string): string => {
  const i = hud.indexOf(selector);
  if (i < 0) throw new Error(`no rule for ${selector}`);
  const open = hud.indexOf('{', i);
  return hud.slice(open + 1, hud.indexOf('}', open));
};

describe('the 2050 bar\'s separators', () => {
  const plate = token('--ed-panel');

  it('draws each plate with an edge that stands out from it (the old --ed-line edge was 1.3:1 and read as none)', () => {
    expect(contrast(token('--ed-line'), plate)).toBeLessThan(1.4);
    expect(contrast(token('--hud-edge'), plate)).toBeGreaterThanOrEqual(2);
    expect(contrast(token('--hud-edge-top'), plate)).toBeGreaterThanOrEqual(2.6);
    // the plates sit on a ground darker than themselves
    expect(luminance(token('--hud-ground'))).toBeLessThan(luminance(plate));
    const r = rule('.controlbar .sh-econ');
    expect(r).toContain('border: 1px solid var(--hud-edge)');
    expect(r).toContain('border-top-color: var(--hud-edge-top)');
    for (const p of ['.controlbar .cb-left', '.controlbar .cb-mid', '.controlbar .cb-right']) expect(hud).toContain(p);
  });

  it('divides the parts inside a plate with a visible rule: the facts from the groups, the queue from the grid, the cash from the power', () => {
    expect(contrast(token('--hud-rule'), plate)).toBeGreaterThanOrEqual(1.5);
    expect(rule('.sh-groups {')).toContain('border-left: 1px solid var(--hud-rule)');
    expect(rule('.cb-queue::after')).toContain('background: var(--hud-rule)');
    expect(rule('.sh-ro + .sh-ro')).toContain('border-top: 1px solid var(--hud-rule)');
  });

  it('keeps the power meter\'s fill inside its well', () => {
    const well = rule('.sh-bar {');
    expect(well).toContain('overflow: hidden');
    expect(rule('.sh-bar > i')).toContain('max-width: 100%');
  });
});

describe('the 2050 selection plate at 1054 x 640', () => {
  it('shrinks the portrait to a cameo-sized picture and the name a step in a narrow plate, so a 16-slot HQ set leaves the name and readouts room (no "COMMAI...")', () => {
    const i = hud.indexOf('@container (max-width: 400px)');
    expect(i).toBeGreaterThan(0);
    const block = hud.slice(i, hud.indexOf('\n}\n', i));
    expect(block).toMatch(/\.cb-mid \.cb-portrait \{[^}]*width: calc\(var\(--hud-tile\) \* 1\.2\)/);
    expect(block).toMatch(/\.cb-mid \.cb-name \{[^}]*font-size: calc\(var\(--u\) \* 25\)/);
    // the .wnd bar and the full-size plate keep the big portrait: the base rule is untouched
    expect(rule('.cb-portrait {')).toContain('width: var(--hud-well)');
  });
  it('balances a command name over its two lines, so "Mesh Firewall I" never leaves the numeral alone', () => {
    expect(rule('.cb-btn-name {')).toContain('text-wrap: balance');
  });
});
