// Owner: WP-D (The original UI and shell). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-D: pure models of the gadgets (hover, push, check,
// radio groups, combo, list, slider) and which of a window's nine draw-data slots EA draws in each state. The slot rules follow the W3D gadget draws [verified]:
//   * push button `W3DGadgetPushButtonImageDraw` (W3DPushButton.cpp:287): three parts when `enabled[5]` (the middle) has an image, left 0 / middle 5 / right 6, pushed 1 / 3 / 4;
//     else one image, `enabled[0]`, `hilite[0]` hovered, `hilite[1]` pushed, `disabled[0]`; a button that draws overlay states (command buttons) always draws its one image and
//     greys it when disabled (`DRAW_IMAGE_GRAYSCALE`), with `Cameo_hilited` / `Cameo_push` over it;
//   * check box `W3DGadgetCheckBoxImageDraw`: the box is slot 1 (unchecked) or 2 (checked) of the state's list, a square of the height less 6 at 3 px from the top;
//   * radio button: three parts 0 / 1 / 2, the hilite list's 3 / 4 / 5 when hovered or chosen;
//   * progress bar `W3DGadgetProgressBarImageDraw`: back 0 / 1 / 2 (left, right, tiled centre), bar 5 / 6 (right, tiled centre) up to the progress;
//   * horizontal slider `W3DGadgetHorizontalSliderImageDraw`: a row of boxes as wide as `disabled[0]` (times the x scale) 2 px apart, `disabled[0]` up to the value, `disabled[1]` after.
import type { UiDrawDataV0, UiDrawStatesV0, UiRgbaV0, UiTextColorsV0, UiWindowV0 } from '@threat-command/packs';

export type GadgetEvent = { type: 'enter' } | { type: 'leave' } | { type: 'down' } | { type: 'up' } | { type: 'key'; key: string };
export interface GadgetState { hover: boolean; pushed: boolean; checked: boolean; enabled: boolean }

export const IDLE: GadgetState = { hover: false, pushed: false, checked: false, enabled: true };

/**
 * A window with EA's NOINPUT status never takes the pointer: the click falls through to what is under it (GameWindowManager's input skips it). The importer camel-cases the
 * .wnd keyword `NOINPUT` to `noinput`; the renderer used to look for `noInput`, so ControlBar.wnd's Munkee (the whole bar's rectangle, NOINPUT) ate the clicks on the
 * battlefield showing above the rail.
 */
export const passesInput = (status: readonly string[]): boolean => status.includes('noinput');

/** The state after an event. A disabled gadget takes hover (EA hilites nothing on it) but never a push. Leaving drops the push: releasing outside does not click. */
export function reduceGadget(state: GadgetState, event: GadgetEvent): GadgetState {
  switch (event.type) {
    case 'enter': return state.hover ? state : { ...state, hover: true };
    case 'leave': return state.hover || state.pushed ? { ...state, hover: false, pushed: false } : state;
    case 'down': return state.enabled ? { ...state, pushed: true } : state;
    case 'up': return state.pushed ? { ...state, pushed: false } : state;
    case 'key': return state;
  }
}

/**
 * Whether the event is a click: EA sends `GBM_SELECTED` on the release over a pushed button, or on the press for a window with `onMouseDown` in its status (the command buttons).
 * Space and Enter click a focused button. A disabled button never clicks.
 */
export function isClick(before: GadgetState, event: GadgetEvent, onMouseDown: boolean): boolean {
  if (!before.enabled) return false;
  if (event.type === 'down') return onMouseDown;
  if (event.type === 'up') return !onMouseDown && before.pushed && before.hover;
  if (event.type === 'key') return event.key === 'Enter' || event.key === ' ';
  return false;
}

export type DrawState = 'enabled' | 'disabled' | 'hilite';
/** The draw-data list a gadget uses now: disabled wins, then hover (or a push, which is also a hover in EA). */
export function drawStateOf(s: GadgetState): DrawState {
  return !s.enabled ? 'disabled' : s.hover || s.pushed ? 'hilite' : 'enabled';
}

const slot = (list: readonly UiDrawDataV0[], i: number): UiDrawDataV0 | undefined => list[i];
const img = (list: readonly UiDrawDataV0[], i: number): string | null => slot(list, i)?.image ?? null;
const visible = (c: UiRgbaV0 | null | undefined): UiRgbaV0 | null => (c === null || c === undefined || c[3] === 0 ? null : c);

/** What a push button draws: three images (left, middle, right), one image, or a filled rectangle with a border. */
export type ButtonLook<I = string> =
  | { kind: 'three'; left: string; middle: string; right: string }
  | { kind: 'one'; image: string | I; grey: boolean }
  | { kind: 'color'; fill: UiRgbaV0 | null; border: UiRgbaV0 | null }
  | { kind: 'none' };

/**
 * EA's choice of images for a push button in a state. `overlay`: the window draws overlay states (command, queue, science and shortcut buttons). `image` replaces slot 0 (a cameo).
 * `imageDraw`: the window's IMAGE status, which picks its draw function once at creation (GameWindowManager.cpp:1882-1885): with it `W3DGadgetPushButtonImageDraw` draws images
 * and never a colour, so a state with no image draws only its text (the promotion panel's Done button, whose frame is in the panel's own art); without it
 * `W3DGadgetPushButtonDraw` draws the colours. Left out, the art decides (images when the draw data has any).
 */
export function buttonLook<I = string>(draw: UiDrawStatesV0, s: GadgetState, opts: { overlay?: boolean; image?: string | I | null; imageDraw?: boolean } = {}): ButtonLook<I> {
  const one: string | I | null = opts.image !== undefined ? opts.image : img(draw.enabled, 0);
  if (opts.overlay === true) return one !== null ? { kind: 'one', image: one, grey: !s.enabled } : { kind: 'none' };
  if (img(draw.enabled, 5) !== null) {
    const list = s.enabled ? (s.hover || s.pushed ? draw.hilite : draw.enabled) : draw.disabled;
    const pushed = s.pushed && s.enabled;
    const [l, m, r] = pushed ? [1, 3, 4] : [0, 5, 6];
    const left = img(list, l);
    const middle = img(list, m);
    const right = img(list, r);
    if (left !== null && middle !== null && right !== null) return { kind: 'three', left, middle, right };
    // EA returns without drawing when a part is missing (W3DPushButton.cpp:572); a pushed state without its own art keeps the hover art
    const fl = img(draw.hilite, 0); const fm = img(draw.hilite, 5); const fr = img(draw.hilite, 6);
    if (pushed && fl !== null && fm !== null && fr !== null) return { kind: 'three', left: fl, middle: fm, right: fr };
    return { kind: 'none' };
  }
  if (one !== null || img(draw.hilite, 0) !== null || img(draw.disabled, 0) !== null) {
    let image: string | I | null = one;
    if (!s.enabled) image = s.checked ? img(draw.disabled, 1) : img(draw.disabled, 0);
    else if (s.pushed) image = img(draw.hilite, 1) ?? img(draw.hilite, 0) ?? one;
    else if (s.hover) image = (s.checked ? img(draw.hilite, 1) : img(draw.hilite, 0)) ?? one;
    else if (s.checked) image = img(draw.hilite, 1) ?? one;
    return image !== null ? { kind: 'one', image, grey: false } : { kind: 'none' };
  }
  if (opts.imageDraw === true) return { kind: 'none' };
  const list = s.enabled ? (s.hover || s.pushed ? draw.hilite : draw.enabled) : draw.disabled;
  const i = s.pushed || s.checked ? 1 : 0;
  const d = slot(list, i) ?? slot(list, 0);
  return { kind: 'color', fill: visible(d?.color), border: visible(d?.border) };
}

/** The text colour and drop colour of a state (`drawButtonText`: disabled, else hilited, else enabled). */
export function textColorOf(colors: UiTextColorsV0 | null, state: DrawState): { color: UiRgbaV0 | null; drop: UiRgbaV0 | null } {
  if (colors === null) return { color: null, drop: null };
  const c = colors[state];
  return { color: visible(c.color), drop: visible(c.border) };
}

/** The check box's box image (slot 1 unchecked, 2 checked of the state's list). */
export function checkBoxImage(draw: UiDrawStatesV0, s: GadgetState): string | null {
  const list = draw[drawStateOf(s)];
  return img(list, s.checked ? 2 : 1);
}

/** The radio button's three parts (`W3DGadgetRadioButtonImageDraw`): chosen draws the hilite list's 3 / 4 / 5 (even when disabled); else the state's 0 / 1 / 2. */
export function radioImages(draw: UiDrawStatesV0, s: GadgetState): [string, string, string] | null {
  const [a, b, c] = s.checked ? [img(draw.hilite, 3), img(draw.hilite, 4), img(draw.hilite, 5)] : (() => {
    const list = draw[drawStateOf(s)];
    return [img(list, 0), img(list, 1), img(list, 2)];
  })();
  return a !== null && b !== null && c !== null ? [a, b, c] : null;
}

/** A radio group: choosing one clears the others of the same `group` (EA `GadgetRadioSetSelection` within the parent). Returns the indices now checked. */
export function chooseRadio(windows: readonly Pick<UiWindowV0, 'parent' | 'data' | 'gadget'>[], checked: ReadonlySet<number>, chosen: number): Set<number> {
  const me = windows[chosen];
  if (me === undefined || me.gadget !== 'radio') return new Set(checked);
  const group = me.data?.kind === 'radio' ? me.data.group : 0;
  const out = new Set<number>();
  for (const i of checked) {
    const w = windows[i];
    const same = w !== undefined && w.gadget === 'radio' && w.parent === me.parent && (w.data?.kind === 'radio' ? w.data.group : 0) === group;
    if (!same) out.add(i);
  }
  out.add(chosen);
  return out;
}

/** The slider's boxes: how many fit the width, how many are filled for the value, and the left inset that centres the row. */
export function sliderBoxes(width: number, boxWidth: number, value: number, min: number, max: number, padding = 2): { boxes: number; filled: number; inset: number; step: number } {
  const bw = Math.max(1, Math.floor(boxWidth));
  const fraction = max > min ? (value - min) / (max - min) : 0;
  const maxSelected = Math.round(fraction * width);
  let start = 0;
  let end = bw;
  let boxes = 0;
  let filled = 0;
  while (end < width) {
    if (start <= maxSelected && value !== min) filled++;
    start = end + padding;
    end = start + bw;
    boxes++;
  }
  const covered = end - bw;
  return { boxes, filled, inset: Math.floor((width - covered) / 2), step: bw + padding };
}

/** The slider value under a pointer at `x` of `width` (clamped, whole numbers). */
export function sliderValueAt(x: number, width: number, min: number, max: number): number {
  const f = width > 0 ? Math.max(0, Math.min(1, x / width)) : 0;
  return Math.round(min + f * (max - min));
}

/** The progress bar's filled width: EA tiles the bar centre up to `progress` percent of the width. */
export function progressWidth(width: number, percent: number): number {
  return Math.round((Math.max(0, Math.min(100, percent)) / 100) * width);
}

/** A list box's scroll: the first row that keeps `selected` in view with `visible` rows shown. */
export function scrollToShow(first: number, selected: number, visibleRows: number, count: number): number {
  const v = Math.max(1, visibleRows);
  let f = first;
  if (selected < f) f = selected;
  if (selected >= f + v) f = selected - v + 1;
  return Math.max(0, Math.min(Math.max(0, count - v), f));
}

/** Arrow keys move a list or combo selection; Home and End jump. Returns the new index (unchanged for other keys). */
export function listKey(index: number, count: number, key: string, page = 8): number {
  if (count <= 0) return -1;
  switch (key) {
    case 'ArrowDown': return Math.min(count - 1, index + 1);
    case 'ArrowUp': return Math.max(0, index - 1);
    case 'PageDown': return Math.min(count - 1, index + page);
    case 'PageUp': return Math.max(0, index - page);
    case 'Home': return 0;
    case 'End': return count - 1;
    default: return index;
  }
}

/**
 * Parts the layout document does not carry (`gen.ui-layout/0` keeps a window's own nine slots only, not the `COMBOBOX…` / `LISTBOX…` / `SLIDERTHUMB…` part blocks). Every stock
 * combo box, list box and slider names the same stock part images, so they are drawn with these [verified in all 80 stock `.wnd` files by the WP-D scratch reader].
 */
export const STOCK_PARTS = {
  entry: { enabled: ['TextEntryEnabledLeftEnd', 'TextEntryEnabledRightEnd', 'TextEntryEnabledRepeatingCenter'], hilite: ['TextEntryHiliteLeftEnd', 'TextEntryHiliteRightEnd', 'TextEntryHiliteRepeatingCenter'], disabled: ['TextEntryDisabledLeftEnd', 'TextEntryDisabledRightEnd', 'TextEntryDisabledRepeatingCenter'] },
  dropDown: { enabled: 'VSliderDownButtonEnabled', hilite: 'VSliderDownButtonHilite', pushed: 'VSliderDownButtonHiliteSelected', disabled: 'VSliderDownButtonDisabled' },
  scrollUp: { enabled: 'VSliderUpButtonEnabled', hilite: 'VSliderUpButtonHilite', pushed: 'VSliderUpButtonHiliteSelected', disabled: 'VSliderUpButtonDisabled' },
  scrollDown: { enabled: 'VSliderDownButtonEnabled', hilite: 'VSliderDownButtonHilite', pushed: 'VSliderDownButtonHiliteSelected', disabled: 'VSliderDownButtonDisabled' },
  thumb: { enabled: 'ScrollBarThumbEnabled', hilite: 'ScrollBarThumbHilite', pushed: 'ScrollBarThumbHiliteSelected', disabled: 'ScrollBarThumbDisabled' },
  listBack: 'BlackSquare',
  rowHilite: ['ListBoxHiliteItemLeftEnd', 'ListBoxHiliteItemRightEnd', 'ListBoxHiliteItemRepeatingCenter'],
  rowSelected: ['ListBoxHiliteSelectedItemLeftEnd', 'ListBoxHiliteSelectedItemRightEnd', 'ListBoxHiliteSelectedItemRepeatingCenter'],
} as const;

/**
 * The gadgets EA lights up under the pointer: only their input functions call `winSetHiliteState` (GadgetPushButton.cpp, GadgetCheckBox.cpp, GadgetRadioButton.cpp,
 * GadgetListBox.cpp, GadgetComboBox.cpp, the two sliders, GadgetTextEntry.cpp). A USER window, static text or progress bar keeps its enabled look, because nothing sets
 * WIN_STATE_HILITED for it and `W3DGameWinDefaultDraw` reads that flag.
 */
export const HILITE_GADGETS: ReadonlySet<string> = new Set(['button', 'checkbox', 'radio', 'list', 'combo', 'slider', 'entry']);

/** `drawStateOf` for a window of gadget kind `gadget`: hover and push count only for the gadgets in `HILITE_GADGETS`. */
export function drawStateFor(gadget: string, s: GadgetState): DrawState {
  return drawStateOf(HILITE_GADGETS.has(gadget) ? s : { ...s, hover: false, pushed: false });
}

/** A list box's scroll bar in creation pixels (GadgetListboxCreateScrollbar, GadgetListBox.cpp:2304-2410; the thumb is `width` x `width + 1`, GameWindowManager.cpp:2352). */
export interface ListScrollBar { up: CreationBox; down: CreationBox; track: CreationBox; thumbHeight: number; width: number }
export interface CreationBox { x: number; y: number; width: number; height: number }
export const LIST_SCROLL_BUTTON = { width: 21, height: 22 } as const;

export function listScrollBar(width: number, height: number): ListScrollBar {
  const bw = LIST_SCROLL_BUTTON.width;
  const bh = LIST_SCROLL_BUTTON.height;
  const x = width - bw - 2;
  return {
    up: { x, y: 2, width: bw, height: bh },
    down: { x, y: height - bh - 2, width: bw, height: bh },
    track: { x, y: bh + 3, width: bw, height: Math.max(0, height - 2 * bh - 6) },
    thumbHeight: bw + 1,
    width: bw,
  };
}

/**
 * Column widths of a list box (GameWindowManager.cpp:2215-2250): one column is the width less the scroll bar and 2; several columns are percentages of the width less
 * the scroll bar. `scrollBarWidth` is 0 for a list without one.
 */
export function listColumnWidths(width: number, columns: number, percents: readonly number[], scrollBarWidth: number): number[] {
  if (columns <= 1 || percents.length === 0) return [width - (scrollBarWidth > 0 ? scrollBarWidth + 2 : 0)];
  const total = width - scrollBarWidth;
  return percents.slice(0, columns).map((p) => Math.floor((p * total) / 100));
}

/** The first visible row after a selection the way MapUtil.cpp:971-982 scrolls the map list: only when the selection is below the last row, then half a page above it. */
export function revealTop(first: number, index: number, visibleRows: number, count: number): number {
  const rows = Math.max(1, visibleRows);
  const top = index >= first + rows ? Math.max(0, index - Math.max(1, Math.floor(rows / 2))) : index >= 0 && index < first ? index : first;
  return Math.max(0, Math.min(Math.max(0, count - rows), top));
}
