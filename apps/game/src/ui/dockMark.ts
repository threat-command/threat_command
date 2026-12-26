// The 2050 game's one sign for a supply dock, the same picture on the radar (ui/minimap.ts) and over the dock on the ground (render/garrisonBadge.ts): a pale crate seen from the front,
// its lid line and its tape in the dark of the plate. Docks used to be the radar's plain grey square and wore nothing on the ground, so two players took the hollow diamonds (the
// structures to capture) for docks. The two signs part on every channel a glance has: a dock is a solid pale square, an objective a hollow dark diamond (a disc on the ground), and
// neither is a player's colour. Only a dock with boxes left wears it: a dry one is a plain grey square again, so the crate means "there is money here". Pure: canvas work and facts.

/** The crate's colours: the HUD's pale ink, and the near-black of the badges' plate for its lines and its edge. */
export const DOCK_INK = '#f2f1ec';
export const DOCK_LINE = '#14171b';

/** The crate on the radar, in CSS pixels: half its side, and the dark edge round it that keeps it off pale terrain (ui/objectiveModel.ts `OBJECTIVE_GLYPH` is the diamond's). */
export const DOCK_GLYPH = { halfPx: 4.25, edgePx: 1.25, linePx: 1.25 } as const;

/** What the client knows of a template that makes it a dock: it holds the boxes gatherers carry off (`supplyFacts.ts`), and it is a source on the map, not a player's drop-off. */
export interface DockInfo { kinds: readonly string[]; supply?: { role: string } }

/** A dock a player can still take boxes from. */
export const isStockedDock = (info: DockInfo | undefined, boxes: number): boolean =>
  info?.supply?.role === 'stock' && info.kinds.includes('supplySource') && boxes > 0;

/** The crate, centred on (x, y) with its side `2 * half`: the box, the lid's line and the tape over it, `line` thick. */
export function drawCrate(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, line: number): void {
  const side = half * 2;
  ctx.fillStyle = DOCK_INK;
  ctx.fillRect(x - half, y - half, side, side);
  ctx.fillStyle = DOCK_LINE;
  const lid = y - half * 0.3;
  ctx.fillRect(x - half, lid - line / 2, side, line);
  ctx.fillRect(x - half * 0.24, y - half, half * 0.48, half * 1.15);
}
