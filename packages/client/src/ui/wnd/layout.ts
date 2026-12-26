// Owner: WP-D (The original UI and shell). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-D: `layoutFor(layout, screen, mode, anchor)`, the box of every window (L-S4).
//   * `fit` (default): one uniform scale, min(w / 800, h / 600) for EA's 800 x 600 creation resolution, and the layout placed by its anchor (the control bar bottom-centre, the
//     shell centred). EA's art keeps its proportions on 16:9 and 4K.
//   * `stretch`: EA's literal scaling (`ControlBarScheme::init`, `resMultiplier = display / creation` per axis): x and y stretch independently and nothing is offset.
// Mutation D-1 (the scale uses the width only) fails `layout.test.ts` and probe P12.
import type { UiLayoutV0 } from '@threat-command/packs';

export type UiScaleMode = 'fit' | 'stretch';
export interface UiBox { x: number; y: number; width: number; height: number }
/** Where a layout sits when `fit` leaves room on an axis: the control bar hugs the bottom, the shortcut bar the right edge, the shell is centred. */
export interface UiAnchor { x: 'left' | 'center' | 'right'; y: 'top' | 'center' | 'bottom' }
export const CENTERED: UiAnchor = { x: 'center', y: 'center' };
export const BOTTOM_CENTER: UiAnchor = { x: 'center', y: 'bottom' };
export const BOTTOM_RIGHT: UiAnchor = { x: 'right', y: 'bottom' };

/** Creation pixels to screen pixels: `screen = offset + creation * scale`, per axis. */
export interface UiTransform { sx: number; sy: number; ox: number; oy: number }

export function layoutTransform(creationRes: readonly [number, number], screen: { width: number; height: number }, mode: UiScaleMode, anchor: UiAnchor = CENTERED): UiTransform {
  const cw = Math.max(1, creationRes[0]);
  const ch = Math.max(1, creationRes[1]);
  if (mode === 'stretch') return { sx: screen.width / cw, sy: screen.height / ch, ox: 0, oy: 0 };
  const s = Math.min(screen.width / cw, screen.height / ch);
  const roomX = screen.width - cw * s;
  const roomY = screen.height - ch * s;
  const ox = anchor.x === 'left' ? 0 : anchor.x === 'right' ? roomX : roomX / 2;
  const oy = anchor.y === 'top' ? 0 : anchor.y === 'bottom' ? roomY : roomY / 2;
  return { sx: s, sy: s, ox, oy };
}

/** One creation-resolution rectangle on the screen. Edges are rounded independently so neighbouring windows share an edge and never open a seam. */
export function boxOf(rect: readonly [number, number, number, number], t: UiTransform): UiBox {
  const x0 = Math.round(t.ox + rect[0] * t.sx);
  const y0 = Math.round(t.oy + rect[1] * t.sy);
  const x1 = Math.round(t.ox + (rect[0] + rect[2]) * t.sx);
  const y1 = Math.round(t.oy + (rect[1] + rect[3]) * t.sy);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** The box of every window of `layout` on a screen of `width` x `height` CSS pixels, index for index. Rectangles are in screen coordinates already (`gen.ui-layout/0`). */
export function layoutFor(layout: UiLayoutV0, screen: { width: number; height: number }, mode: UiScaleMode, anchor: UiAnchor = CENTERED): UiBox[] {
  const t = layoutTransform(layout.creationRes, screen, mode, anchor);
  return layout.windows.map((w) => boxOf(w.rect, t));
}

/**
 * The growth a font gets: EA `GlobalLanguage::adjustFontSize` (`GlobalLanguage.cpp:192`): `1 + (growth - 1) * ResolutionFontAdjustment`, clamped to 1..2. EA's growth is the x
 * resolution over 800; in `fit` mode the layout grows uniformly, so its scale is the growth.
 */
export function fontGrowth(t: UiTransform, adjustment: number): number {
  const g = 1 + (t.sx - 1) * adjustment;
  return Math.max(1, Math.min(2, g));
}

/**
 * How the shell screens scale. EA's shell is authored at 800 x 600 (the `CREATIONRESOLUTION` header) and `GameWindowManagerScript.cpp:533-538` multiplies every window region by
 * `display / creation` per axis (`xScale`, `yScale`), with no letterbox, so the menus, message boxes and their dim backdrop fill a widescreen display. The host's `fit` option
 * is for the in-game bars (which EA positions by anchor); the shell always stretches. Text still grows by the x ratio (`fontGrowth`), as in EA.
 */
export function shellScaleMode(_hostScale: UiScaleMode): UiScaleMode {
  return 'stretch';
}
