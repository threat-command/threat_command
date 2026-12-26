// Owner: WP-D (The original UI and shell). Stub of the Look milestone phase 0 (docs/plans/milestone-look.md 11.1), filled by WP-D: the CSS font of a `.wnd` window; probe P14.
//
// How EA draws text (WW3D2 `FontCharsClass::Create_GDI_Font`, `render2dsentence.cpp:1511-1545` [verified]):
//   * the cell height is `-MulDiv(points, 96, 72)`: a point size becomes points x 96 / 72 pixels, the CSS font size;
//   * the face named "Generals" is NOT a font file: the renderer swaps it for Arial with GDI's average character width forced to 0.40 of the height ("one pixel tighter"). Arial's own
//     average width is 0.441 of the height (OS/2 `xAvgCharWidth` 904 / 2048), so "Generals" is Arial squeezed to 0.40 / 0.441 = 0.907 of its width;
//   * point sizes grow with the resolution by `GlobalLanguage::adjustFontSize` (`fontGrowth` in layout.ts), floored to whole points.
// Decision L-S3: faces are system fonts by name with the stack of `gen.ui-fonts/0`; nothing is shipped.
import type { UiFontsV0 } from '@threat-command/packs';

/** Arial's average character width over its em (OS/2 xAvgCharWidth 904 / unitsPerEm 2048). */
export const ARIAL_AVERAGE_WIDTH = 904 / 2048;
/** The width EA forces for "Generals", over the cell height (`fontWidth = -font_height * 0.40f`). */
export const GENERALS_WIDTH = 0.4;
/** The horizontal squeeze that turns Arial into EA's "Generals". */
export const GENERALS_SQUEEZE = GENERALS_WIDTH / ARIAL_AVERAGE_WIDTH;

const ARIAL_STACK = 'Arial, "Helvetica Neue", Helvetica, sans-serif';
/** Stacks for faces the fonts document does not list (an old pack, a synthetic layout). */
const FALLBACK: Readonly<Record<string, string>> = {
  arial: ARIAL_STACK,
  'times new roman': '"Times New Roman", Times, Georgia, serif',
  'courier new': '"Courier New", Courier, monospace',
  courier: 'Courier, "Courier New", monospace',
  'arial unicode ms': '"Arial Unicode MS", Arial, "Helvetica Neue", sans-serif',
  // not in the install or on macOS (plan 3.3): the nearest system faces (L-S3 default)
  'placard mt condensed': '"Placard MT Condensed", "Arial Narrow", Arial, sans-serif',
  'abadi mt': '"Abadi MT", "Abadi MT Condensed Light", Arial, sans-serif',
};

export interface FontSpec {
  /** The CSS `font-family` stack. */
  family: string;
  /** CSS pixels of the em (the GDI cell height). */
  px: number;
  weight: 400 | 700;
  /** Horizontal squeeze to draw with (`transform: scaleX`); 1 for every face but "Generals". */
  scaleX: number;
  /** The point size EA draws at after the resolution growth. */
  points: number;
}

/** The stack for a face: EA's "Generals" is always Arial; otherwise the fonts document's stack (case-insensitive), else the built-in one, else the face then sans-serif. */
export function fontStack(fonts: UiFontsV0 | null, face: string): string {
  const key = face.toLowerCase();
  if (key === 'generals') return ARIAL_STACK;
  const doc = fonts?.fonts.find((f) => f.face.toLowerCase() === key)?.css;
  return doc ?? FALLBACK[key] ?? `"${face}", ${ARIAL_STACK}`;
}

export function fontSpec(fonts: UiFontsV0 | null, face: string, size: number, bold: boolean, growth: number): FontSpec {
  const points = Math.max(1, Math.floor(size * growth));
  return {
    family: fontStack(fonts, face), px: (points * 96) / 72, weight: bold ? 700 : 400,
    scaleX: face.toLowerCase() === 'generals' ? GENERALS_SQUEEZE : 1, points,
  };
}

/** The CSS font shorthand for a (face, size, bold) variant at a font growth (`fontGrowth`). The squeeze of "Generals" is applied by the renderer (`FontSpec.scaleX`). */
export function cssFont(fonts: UiFontsV0 | null, face: string, size: number, bold: boolean, scale: number): string {
  const s = fontSpec(fonts, face, size, bold, scale);
  return `${s.weight} ${round2(s.px)}px ${s.family}`;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
