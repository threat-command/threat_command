// Annotations on the screenshot: rectangles and arrows in a bright colour, with undo. Coordinates are in screenshot pixels, so the annotated copy is drawn at full resolution.

export type Tool = 'rect' | 'arrow';
export interface Shape { tool: Tool; x0: number; y0: number; x1: number; y1: number }

/** The colour: a hot pink that no HUD of either game uses, with a dark halo so it reads on bright terrain and dark panels alike. */
export const ANNOTATION_COLOR = '#ff2d87';
export const HALO_COLOR = 'rgba(0, 0, 0, 0.75)';

/** The list of shapes drawn so far. Undo drops the last; a shape too small to be deliberate (a click) is not kept. */
export class AnnotationStack {
  private list: Shape[] = [];
  get shapes(): readonly Shape[] { return this.list; }
  get count(): number { return this.list.length; }
  get canUndo(): boolean { return this.list.length > 0; }
  /** `minSize`: the smallest drag (in screenshot pixels, either axis) that counts as a shape. Returns whether it was kept. */
  add(s: Shape, minSize = 6): boolean {
    if (Math.abs(s.x1 - s.x0) < minSize && Math.abs(s.y1 - s.y0) < minSize) return false;
    this.list.push({ ...s });
    return true;
  }
  undo(): Shape | undefined { return this.list.pop(); }
  clear(): void { this.list = []; }
}

/** The two barbs of an arrow head at (x1, y1), pointing away from (x0, y0). */
export function arrowHead(x0: number, y0: number, x1: number, y1: number, size: number): [{ x: number; y: number }, { x: number; y: number }] {
  const a = Math.atan2(y1 - y0, x1 - x0);
  const spread = Math.PI / 7;
  return [
    { x: x1 - size * Math.cos(a - spread), y: y1 - size * Math.sin(a - spread) },
    { x: x1 - size * Math.cos(a + spread), y: y1 - size * Math.sin(a + spread) },
  ];
}

/** The 2D drawing calls the shapes need (a real `CanvasRenderingContext2D` satisfies it; tests record the calls). */
export interface Draw2D {
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineJoin: CanvasLineJoin;
  lineCap: CanvasLineCap;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
  stroke(): void;
  rect(x: number, y: number, w: number, h: number): void;
}

/** Draws the shapes: a dark halo stroke, then the bright one. `unit` is the line width of one "pixel" of the UI (the screenshot's device pixel ratio). */
export function drawShapes(ctx: Draw2D, shapes: readonly Shape[], unit = 1): void {
  const line = Math.max(3, 3 * unit);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const pass of [{ color: HALO_COLOR, width: line + 3 * unit }, { color: ANNOTATION_COLOR, width: line }] as const) {
    ctx.strokeStyle = pass.color;
    ctx.lineWidth = pass.width;
    for (const s of shapes) {
      ctx.beginPath();
      if (s.tool === 'rect') {
        ctx.rect(Math.min(s.x0, s.x1), Math.min(s.y0, s.y1), Math.abs(s.x1 - s.x0), Math.abs(s.y1 - s.y0));
      } else {
        ctx.moveTo(s.x0, s.y0);
        ctx.lineTo(s.x1, s.y1);
        const [a, b] = arrowHead(s.x0, s.y0, s.x1, s.y1, Math.max(16, 14 * unit));
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(a.x, a.y);
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
    }
  }
}
