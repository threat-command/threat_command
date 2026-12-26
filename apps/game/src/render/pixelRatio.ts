// The game's render resolution against the screen's pixel density (decision recorded in docs/decisions.md, "2050 look pass"), and the one place the
// hardware scaling level is worked out for a window of any size (decision "Live resize", docs/decisions.md).
/** The most device pixels per CSS pixel the game renders: 2 covers Retina and most phones; a 3x phone at 3 would draw 2.25 times the pixels for little visible gain. */
export const MAX_PIXEL_RATIO = 2;

/** The most backing pixels along either side of the render target. A window of 3840 CSS pixels at ratio 2 is 7680 and still drawn; beyond this the level rises so the target stays inside what a GPU holds (the shroud, shadow and post-process targets are all this size). */
export const MAX_RENDER_SIDE = 8192;

/** The most backing pixels in the whole render target (25 million: a 6K Retina display at ratio 2 is 20 million). Each full-size target (colour, depth and stencil, the shroud's depth map and post-process, the frame copy) is 4 bytes a pixel, so a 3840 pixel wide window at ratio 2 (33 million) is over half a gigabyte of them; the level rises so the target stays inside this. */
export const MAX_RENDER_PIXELS = 25_000_000;

/** The lowest hardware scaling level (the most pixels) the render target limits allow for a window of this CSS size: a supersampled level is held to it. */
export function minScalingLevel(css: { width: number; height: number }, maxSide: number = MAX_RENDER_SIDE, maxPixels: number = MAX_RENDER_PIXELS): number {
  if (!(css.width > 0 && css.height > 0)) return 0;
  return Math.max(Math.max(css.width, css.height) / maxSide, Math.sqrt((css.width * css.height) / maxPixels));
}

/** The window's scaling level at a quality scale (2: supersampled, 0.55: the governor's floor), never below what the render target limits allow. `Scene.applySize` uses it. */
export function qualityScalingLevel(ratio: number, css: { width: number; height: number }, qualityScale: number): number {
  return Math.max(windowScalingLevel(ratio, css) / qualityScale, minScalingLevel(css));
}

/** Babylon's hardware scaling level for the window: the inverse of the device pixel ratio, capped at `MAX_PIXEL_RATIO`, and never above 1 (never below the CSS size). */
export function windowScalingLevel(ratio: number = (globalThis as { devicePixelRatio?: number }).devicePixelRatio ?? 1, css?: { width: number; height: number }, maxSide: number = MAX_RENDER_SIDE, maxPixels: number = MAX_RENDER_PIXELS): number {
  const r = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  let level = 1 / Math.min(MAX_PIXEL_RATIO, Math.max(1, r));
  if (css !== undefined && css.width > 0 && css.height > 0 && maxSide > 0) {
    // the longer side of the target must stay within maxSide
    level = Math.max(level, Math.max(css.width, css.height) / maxSide);
    // and the whole of it within maxPixels
    level = Math.max(level, Math.sqrt((css.width * css.height) / maxPixels));
  }
  return level;
}

/** A fixed render size (`?res=` and the Options Resolution): the level that makes the target `fixedWidth` pixels wide in a canvas `cssWidth` CSS pixels wide, worked out again at every size so the render size does not follow the window. */
export function fixedScalingLevel(cssWidth: number, fixedWidth: number): number {
  return cssWidth > 0 && fixedWidth > 0 ? cssWidth / fixedWidth : 1;
}
