// In-memory patches of a `.wnd` layout's windows (decision MOD-D3). Zero Hour's options menu has no spare button, so the "Mod Units" button reuses one of EA's own windows that the
// game never shows (`ButtonKeyboardOptions`) and moves it into the place of the Network block, which this engine has no use for. The patch is applied to a COPY of the layout's
// window list when the shell builds its view: the cached skin documents and the load cache are not touched, and nothing is ever written back to the install (EA data is read,
// never edited). Pure: a window list in, a window list out.
import type { UiWindowV0 } from '@threat-command/packs';

/** What changes in one window: status flags to add or remove (engine camel case, `hidden`, `enabled`...), and its rectangle (creation-resolution pixels, screen coordinates). */
export interface WindowPatch {
  readonly addStatus?: readonly string[];
  readonly removeStatus?: readonly string[];
  readonly rect?: readonly [number, number, number, number];
  /** The full name of another window whose font and text colours the patched window takes (EA's spare button has none of its own that match the menu's). */
  readonly textFrom?: string;
}

/** Patches by the window's full name as the `.wnd` writes it (`OptionsMenu.wnd:ButtonKeyboardOptions`). */
export type LayoutPatch = Readonly<Record<string, WindowPatch>>;

/**
 * `windows` with `patch` applied, copy-on-write: a window the patch names is replaced by a patched copy (its `status` and `rect` arrays are new), every other window is the same
 * object, and the input list and its windows are never changed. A name the layout does not have is ignored.
 */
export function patchLayout(windows: readonly UiWindowV0[], patch: LayoutPatch): UiWindowV0[] {
  return windows.map((w) => {
    const p = patch[w.name];
    if (p === undefined) return w;
    const status = w.status.filter((f) => !(p.removeStatus ?? []).includes(f));
    for (const f of p.addStatus ?? []) if (!status.includes(f)) status.push(f);
    const rect: UiWindowV0['rect'] = p.rect === undefined ? [...w.rect] : [...p.rect];
    const from = p.textFrom === undefined ? undefined : windows.find((x) => x.name === p.textFrom);
    return { ...w, status, rect, ...(from === undefined ? {} : { font: from.font, textColors: from.textColors }) };
  });
}
