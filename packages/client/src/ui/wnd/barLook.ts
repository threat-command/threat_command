// Owner: WP-D (The original UI and shell). The control bar's look beyond its windows, as pure data the DOM view draws (solar.io's five items of 2026-10-21, and his HUD notes of the
// same day: "They aren't widescreen yet and they are missing lines to separate the components"):
//   * `wideCuts` / `wideRegion` / `wideBox` / `wideArt` / `wideArtRange`: the bar on a screen wider than 4:3, the way the community's widescreen bars (the RotR widescreen
//     command bars, GenTool's Control Bar Pro) do it: the radar module at the screen's left edge, the right HUD with the general's and min-max buttons at its right edge, and
//     the command panel between them, wider. `fit` keeps EA's 800 x 600 proportions, so the 4:3 bar is a centred strip; the command grid's extent splits its windows: those
//     left of the grid follow the screen's left edge, those right of it the right edge, the grid, the money box and the power meter stay centred, and a window across the
//     whole grid (the bar's parent, its click-taking body) spans the screen. The scheme art is cut the same way into three pieces, each drawn at its windows' offset, so every
//     frame stays registered to the windows it surrounds; the gaps between them are the command panel itself: one image column inside the panel, between the grid's edge and
//     the power meter's (the rail's tube over the panel's top rims and its scan-line screen, every row running horizontally), stretched across. So the rail, the rims and the
//     screen run unbroken from the radar module to the right HUD, and the separators are EA's own: the radar's rim, the options column, the panel's spines. `stretch` is EA's
//     literal stretch: one piece, nothing moves.
//   * `stageOffset` / `toggleStage` / `toggleImageRoles`: the min-max button (`ButtonLarge`, ControlBarCallback.cpp:434-437 `toggleControlBarStage`): DEFAULT <-> LOW. LOW puts
//     the bar's parent at 90 % of the display height (`setLowControlBarConfig`, ControlBar.cpp:3053-3068), so only the top strip of the bar shows, and the button takes the
//     scheme's "up" art (`setUpDownImages`, :3152-3170). The move is immediate in EA (`winSetPosition`); the slide animation EA has is `ShowControlBar`/`HideControlBar` for
//     scripts, not this button.
//   * `commandBarGrid`: `W3DCommandBarGridDraw` (W3DControlBar.cpp:466-489): the selection window's border in `CommandBarBorderColor` and four lines at a third and two thirds.
//   * `NO_DRAW_ROLES`: windows of ControlBar.wnd whose EA draw callback draws nothing (`W3DNoDraw`, and `W3DCommandBarTopDraw` whose body is commented out, :616-633), so their
//     .wnd colours must not be filled.
//   * `escapeAction`: what Escape does in a game (`MSG_META_OPTIONS` -> `ToggleQuitMenu`, CommandXlat.cpp:3115-3119, QuitMenu.cpp:284-453).
import type { UiBox, UiTransform } from './layout';
import { boxOf } from './layout';
import type { SchemePart } from './scheme';
import { CB } from './roles';

// ---- widescreen ----

/** Where a window of the bar goes on a screen wider than 4:3: with the screen's left edge, centred, with its right edge, or across the screen. */
export type WideRegion = 'left' | 'center' | 'right' | 'span';

/** The window cuts in creation x: a window wholly left of `left` follows the screen's left edge, one wholly right of `right` its right edge. */
export interface WideCuts { left: number; right: number }

type Rect = readonly [number, number, number, number];

/** The cuts of a control bar layout: the extent of its command grid (ControlBar.wnd's 14 ButtonCommand windows, x 223 to 603 in stock). Null without a grid. */
export function wideCuts(grid: readonly Rect[]): WideCuts | null {
  if (grid.length === 0) return null;
  return { left: Math.min(...grid.map((r) => r[0])), right: Math.max(...grid.map((r) => r[0] + r[2])) };
}

/** The region of a rectangle: wholly left or right of the grid, across both cuts (the bar's parent and body), else centred; one across a single cut goes by its middle. */
export function wideRegion(rect: Rect, cuts: WideCuts): WideRegion {
  const x0 = rect[0];
  const x1 = rect[0] + rect[2];
  if (x1 <= cuts.left) return 'left';
  if (x0 >= cuts.right) return 'right';
  if (x0 < cuts.left && x1 > cuts.right) return 'span';
  const mid = (x0 + x1) / 2;
  return mid < cuts.left ? 'left' : mid > cuts.right ? 'right' : 'center';
}

/** How far the outer modules move: the room `fit` leaves on each side of the 4:3 bar. 0 in `stretch` mode and on a screen not wider than the layout. */
export function wideShift(t: UiTransform): number {
  return t.sx === t.sy && t.ox > 0 ? t.ox : 0;
}

/** The transform of a region: the left modules to the screen's left edge, the right ones to its right edge. */
function regionT(t: UiTransform, region: 'left' | 'center' | 'right'): UiTransform {
  const shift = wideShift(t);
  return region === 'left' ? { ...t, ox: t.ox - shift } : region === 'right' ? { ...t, ox: t.ox + shift } : t;
}

/** The screen box of a bar rectangle (a window's, or one the scheme moves a window to). `boxOf` when there is no room or no cuts. */
export function wideBox(rect: Rect, t: UiTransform, cuts: WideCuts | null): UiBox {
  if (cuts === null || wideShift(t) === 0) return boxOf(rect, t);
  const region = wideRegion(rect, cuts);
  if (region !== 'span') return boxOf(rect, regionT(t, region));
  const l = boxOf(rect, regionT(t, 'left'));
  const r = boxOf(rect, regionT(t, 'right'));
  return { x: l.x, y: l.y, width: r.x + r.width - l.x, height: l.height };
}

/** A run of a part's image columns [src, src + width), the image's full height, drawn into a screen box. */
export interface ArtSlice { src: number; width: number; box: UiBox }

/**
 * The image columns each side's cut may take, [from, to]: inside the command panel between the grid's edge and the power meter's end, so the options column stays with the
 * radar, the meter and the money box with the grid, and the right slope with the right HUD. Without a meter, the outer quarter of the grid's extent.
 */
export function wideArtRange(part: { x: number; width: number }, imageWidth: number, cuts: WideCuts, meter: Rect | null): { left: [number, number]; right: [number, number] } {
  const iw = Math.floor(imageWidth);
  const col = (x: number): number => Math.max(0, Math.min(iw - 1, Math.round(((x - part.x) * iw) / part.width)));
  const quarter = (cuts.right - cuts.left) / 4;
  const ml = meter === null ? cuts.left + quarter : meter[0];
  const mr = meter === null ? cuts.right - quarter : meter[0] + meter[2];
  return { left: [col(cuts.left), col(ml)], right: [col(mr), col(cuts.right)] };
}

/**
 * The scheme part as its widescreen pieces: the left piece (image columns before `columns.left`) with the left modules, the centre piece with the grid, the right piece (from
 * `columns.right`) with the right modules, and the two gaps between them, each the cut column stretched across. Contiguous from the screen's left edge to its right edge. One
 * piece where `wideBox` moves nothing, and for a part inside one region (it moves with that region).
 */
export function wideArt(part: SchemePart, imageWidth: number, t: UiTransform, cuts: WideCuts | null, columns: { left: number; right: number } | null): ArtSlice[] {
  const iw = Math.max(1, Math.floor(imageWidth));
  const rect: Rect = [part.x, part.y, part.width, part.height];
  if (cuts === null || columns === null || wideShift(t) === 0 || iw < 3 || wideRegion(rect, cuts) !== 'span') return [{ src: 0, width: iw, box: wideBox(rect, t, cuts) }];
  const cl = Math.max(1, Math.min(iw - 2, Math.round(columns.left)));
  const cr = Math.max(cl + 1, Math.min(iw - 1, Math.round(columns.right)));
  const xOf = (c: number): number => part.x + (c * part.width) / iw;
  const slice = (src: number, width: number, region: 'left' | 'center' | 'right'): ArtSlice => ({ src, width, box: boxOf([xOf(src), part.y, xOf(src + width) - xOf(src), part.height], regionT(t, region)) });
  const left = slice(0, cl, 'left');
  const center = slice(cl, cr - cl, 'center');
  const right = slice(cr, iw - cr, 'right');
  const gap = (a: UiBox, b: UiBox, src: number): ArtSlice => ({ src, width: 1, box: { x: a.x + a.width, y: a.y, width: b.x - (a.x + a.width), height: a.height } });
  return [left, gap(left.box, center.box, cl), center, gap(center.box, right.box, cr), right];
}

/**
 * The column in [from, to) of an RGBA image that differs least from its neighbours (the sum over every row of the absolute channel differences to the `reach` columns on
 * each side): stretched sideways it shows no seam, because the art there already runs horizontally. The first such column wins a tie.
 */
export function stretchColumn(rgba: ArrayLike<number>, width: number, height: number, from: number, to: number, reach = 4): number {
  const lo = Math.max(reach, Math.min(from, width - 1 - reach));
  const hi = Math.min(width - reach, Math.max(to, lo + 1));
  let best = lo;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let x = lo; x < hi; x++) {
    let cost = 0;
    for (let y = 0; y < height; y++) {
      const p = (y * width + x) * 4;
      for (let d = 1; d <= reach; d++) {
        for (const q of [p - d * 4, p + d * 4]) for (let c = 0; c < 4; c++) cost += Math.abs((rgba[p + c] as number) - (rgba[q + c] as number));
      }
    }
    if (cost < bestCost) { bestCost = cost; best = x; }
  }
  return best;
}

// ---- the min-max button ----

export type BarStage = 'default' | 'low';

export const toggleStage = (s: BarStage): BarStage => (s === 'default' ? 'low' : 'default');

/**
 * How far down the bar moves in a stage, in creation pixels of its layout: LOW puts the parent's top at 90 % of the screen (`pos.y = H - .1 * H`), DEFAULT where the layout has
 * it. `masterTop` is the parent window's top (ControlBarParent, 416 in stock).
 */
export function stageOffset(stage: BarStage, masterTop: number, creationRes: readonly [number, number]): number {
  return stage === 'low' ? Math.max(0, creationRes[1] * 0.9 - masterTop) : 0;
}

/** The scheme images the min-max button shows (`setUpDownImages`): the "up" set while the bar is low, the "down" set otherwise. */
export function toggleImageRoles(stage: BarStage): { on: 'toggleUpOn' | 'toggleDownOn'; hover: 'toggleUpIn' | 'toggleDownIn'; pushed: 'toggleUpPushed' | 'toggleDownPushed' } {
  return stage === 'low' ? { on: 'toggleUpOn', hover: 'toggleUpIn', pushed: 'toggleUpPushed' } : { on: 'toggleDownOn', hover: 'toggleDownIn', pushed: 'toggleDownPushed' };
}

// ---- outlines ----

export interface GridLine { x: number; y: number; width: number; height: number }

/** `W3DCommandBarGridDraw`: inside the window's one-pixel border, horizontal lines at 0.33 and 0.66 of its height and vertical ones at 0.33 and 0.66 of its width. */
export function commandBarGrid(box: { width: number; height: number }): { border: true; lines: GridLine[] } {
  const w = Math.max(0, Math.round(box.width));
  const h = Math.max(0, Math.round(box.height));
  const lines: GridLine[] = [];
  for (const f of [0.33, 0.66]) lines.push({ x: 0, y: Math.floor(h * f), width: w, height: 1 });
  for (const f of [0.33, 0.66]) lines.push({ x: Math.floor(w * f), y: 0, width: 1, height: h });
  return { border: true, lines };
}

/** ControlBar.wnd windows that have a role and whose EA draw callback draws nothing (W3DNoDraw / W3DCommandBarTopDraw). */
export const NO_DRAW_ROLES: ReadonlySet<string> = new Set([CB.centerBackground, CB.onTopDraw, CB.beacon, CB.commandWindow, CB.underConstruction, CB.oclTimer]);

// ---- Escape ----

export type EscapeAction = 'none' | 'cancelMode' | 'openQuit' | 'closeQuit' | 'closeOptions' | 'closeSaveLoad';

export interface EscapeContext {
  /** A skirmish is on screen (the shell's game screen). */
  inGame: boolean;
  /** The game is over (victory or defeat is up): EA's `ToggleQuitMenu` returns at once while the script engine ends the game (QuitMenu.cpp:289). */
  ending: boolean;
  /** The shell's window over the game. */
  overlay: 'quit' | 'options' | 'confirmExit' | 'mapSelect' | 'saveLoad' | null;
  /** A placement, a power's aim, a guard, rally or attack-move click is armed. */
  modeActive: boolean;
}

/**
 * Escape in a game: with the options menu up it is the options' Back (QuitMenu.cpp:304-312); with the quit menu up it closes the menu (and its confirmation box, :325-335) and
 * resumes; otherwise it opens the quit menu and pauses. An armed mode is cancelled first and the menu stays shut (solar.io, 2026-10-21; EA has no such step, its Escape always
 * toggles the menu).
 */
export function escapeAction(c: EscapeContext): EscapeAction {
  if (!c.inGame) return 'none';
  if (c.overlay === 'options') return 'closeOptions';
  if (c.overlay === 'saveLoad') return 'closeSaveLoad'; // the save/load window's own Back (QuitMenu.cpp:313-321 sends it GBM_SELECTED)
  if (c.overlay === 'quit') return 'closeQuit';
  if (c.overlay !== null) return 'none';
  if (c.modeActive) return 'cancelMode';
  if (c.ending) return 'none';
  return 'openQuit';
}
