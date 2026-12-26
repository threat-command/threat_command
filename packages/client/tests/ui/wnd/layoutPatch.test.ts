// MOD-D3 (docs/plans/mod-app.md 5.1): the options menu's in-memory window patch. Synthetic windows only (names and rectangles made up, no EA data).
import { describe, expect, it } from 'vitest';
import type { UiWindowV0 } from '@threat-command/packs';
import { patchLayout } from '../../../src/ui/wnd/layoutPatch';
import { MOD_UNITS_LABEL, MOD_UNITS_WINDOW, OPTIONS_LAYOUT_PATCH, hiddenInOptions } from '../../../src/ui/shellModel';

const win = (name: string, status: string[], rect: [number, number, number, number], parent: number | null = null): UiWindowV0 => ({
  name, parent, role: null, gadget: 'pushButton' as UiWindowV0['gadget'], mouseTrack: false, status, rect, label: null, tooltip: null, tooltipDelayMs: null, font: null,
  textColors: null, draw: { enabled: [], disabled: [], hilite: [] }, data: null, headerTemplate: null,
});

const windows = (): UiWindowV0[] => [
  win('OptionsMenu.wnd:Parent', ['enabled'], [0, 0, 800, 600]),
  win('OptionsMenu.wnd:NetworkParent', ['enabled'], [151, 399, 484, 121], 0),
  win('OptionsMenu.wnd:ButtonAccept', ['enabled', 'image'], [312, 528, 159, 32], 0),
  win('OptionsMenu.wnd:ButtonKeyboardOptions', ['enabled', 'hidden', 'image'], [747, 127, 176, 40], 0),
];

describe('patchLayout', () => {
  it('unhides the spare button at the size of Accept inside the freed Network block, and leaves every other window as it was', () => {
    const before = windows();
    const out = patchLayout(before, OPTIONS_LAYOUT_PATCH);
    const button = out.find((w) => w.name === MOD_UNITS_WINDOW)!;
    expect(button.status).toEqual(['enabled', 'image']);
    expect(button.rect).toEqual([312, 444, 159, 32]);
    expect(out.map((w) => w.name)).toEqual(before.map((w) => w.name));
    for (const name of ['Parent', 'NetworkParent', 'ButtonAccept']) {
      const i = before.findIndex((w) => w.name === `OptionsMenu.wnd:${name}`);
      expect(out[i], name).toBe(before[i]); // the same object: only the named window was copied
    }
  });

  it('is copy-on-write: the input list and its windows keep their hidden flag and their off-screen rectangle', () => {
    const before = windows();
    const snapshot = JSON.parse(JSON.stringify(before));
    const out = patchLayout(before, OPTIONS_LAYOUT_PATCH);
    expect(out).not.toBe(before);
    expect(before).toEqual(snapshot);
    const original = before.find((w) => w.name === MOD_UNITS_WINDOW)!;
    expect(original.status).toEqual(['enabled', 'hidden', 'image']);
    expect(original.rect).toEqual([747, 127, 176, 40]);
    const patched = out.find((w) => w.name === MOD_UNITS_WINDOW)!;
    expect(patched.status).not.toBe(original.status);
    expect(patched.rect).not.toBe(original.rect);
  });

  it('takes the font and text colours of Accept, so the label matches the menu', () => {
    const base = windows();
    const accept = base.find((w) => w.name === 'OptionsMenu.wnd:ButtonAccept')!;
    accept.font = { face: 'Arial', size: 14, bold: true };
    accept.textColors = { enabled: { color: [255, 255, 255, 255], border: null }, disabled: { color: null, border: null }, hilite: { color: null, border: null } } as never;
    const out = patchLayout(base, OPTIONS_LAYOUT_PATCH);
    const button = out.find((w) => w.name === MOD_UNITS_WINDOW)!;
    expect(button.font).toEqual({ face: 'Arial', size: 14, bold: true });
    expect(button.textColors).toBe(accept.textColors);
    expect(base.find((w) => w.name === MOD_UNITS_WINDOW)!.font).toBeNull();
  });

  it('adds a status flag once and ignores a name the layout does not have', () => {
    const out = patchLayout(windows(), { 'OptionsMenu.wnd:ButtonAccept': { addStatus: ['enabled', 'hidden'] }, 'OptionsMenu.wnd:NoSuchWindow': { rect: [1, 2, 3, 4] } });
    expect(out.find((w) => w.name === 'OptionsMenu.wnd:ButtonAccept')!.status).toEqual(['enabled', 'image', 'hidden']);
    expect(out).toHaveLength(4);
  });
});

describe('the options menu patch table', () => {
  it('names the spare keyboard button, labels it Mod Units, and hides the Network block through hiddenInOptions', () => {
    expect(MOD_UNITS_WINDOW).toBe('OptionsMenu.wnd:ButtonKeyboardOptions');
    expect(MOD_UNITS_LABEL).toBe('Mod Units');
    expect(Object.keys(OPTIONS_LAYOUT_PATCH)).toEqual(['OptionsMenu.wnd:ButtonKeyboardOptions']);
    expect(hiddenInOptions('OptionsMenu.wnd:NetworkParent')).toBe(true);
    expect(hiddenInOptions('NetworkParent')).toBe(true);
    expect(hiddenInOptions('OptionsMenu.wnd:WinAdvancedDisplayOptions')).toBe(true);
    expect(hiddenInOptions('OptionsMenu.wnd:ButtonAccept')).toBe(false);
    expect(hiddenInOptions('OptionsMenu.wnd:ButtonKeyboardOptions')).toBe(false);
  });
});
