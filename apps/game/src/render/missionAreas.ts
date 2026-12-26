// A running mission's shown areas on the ground (docs/plans/campaign-act2.md R1; which areas and their look: ui/theme2050/campaign/areas.ts): a faint wash over each area, then
// every ring's dark halo, then every ring's edge in the 2050 signal, so where two rings cross neither halo cuts the other's line.
// A screen-space SVG over the scene, like the Mesh and the Guard Area rings (ui/meshOverlay.ts, ui/zoneRings.ts), not a mesh in it: the shroud is a pass over the finished image
// (shroudLayer.ts), and a ring the mission shows must read on ground nobody has scouted yet (2.2's detection ranges are planned before the first scout goes out). The app hands over
// a projector that puts a world point at the ground's height on the screen; nothing here reads the sim. While the same areas stay up their nodes are kept and only moved.
import { projectToScreen } from '../input/selection';
import { AREA_COLOR, AREA_GROUND, AREA_HALO, AREA_NAME, areaEdge, type ShownArea } from '../ui/theme2050/campaign/areas';

export interface ScreenPt { x: number; y: number }
/** A world point on the ground to the screen; null when it falls behind the camera. */
export type GroundProjector = (x: number, y: number) => ScreenPt | null;

/**
 * The app's projector: a world point lifted a unit over the ground (as the Guard Area rings are), through the camera's view-projection matrix, to screen pixels. The sim's y is the
 * scene's -z.
 */
export function groundProjector(m: ArrayLike<number>, height: (x: number, y: number) => number, width: number, screenHeight: number): GroundProjector {
  return (x, y) => projectToScreen(m, x, height(x, y) + 1, -y, width, screenHeight);
}

/** One area as drawn: the wash's outline, and the edge as one closed ring or, when part of it falls behind the camera, the open runs either side. */
export interface AreaShape { id: string; wash: ScreenPt[]; closed: boolean; runs: ScreenPt[][]; label?: { text: string; x: number; y: number } }

/** The edge's projected points as runs: the whole closed ring when every point lands, else the runs between the lost points (one that wraps past the first point stays whole). */
export function edgeRuns(points: readonly (ScreenPt | null)[]): { closed: boolean; runs: ScreenPt[][] } {
  const lost = points.findIndex((p) => p === null);
  if (lost < 0) return { closed: true, runs: points.length >= 3 ? [points as ScreenPt[]] : [] };
  const from = [...points.slice(lost + 1), ...points.slice(0, lost + 1)];
  const runs: ScreenPt[][] = [];
  let cur: ScreenPt[] = [];
  for (const p of from) {
    if (p === null) { if (cur.length >= 2) runs.push(cur); cur = []; continue; }
    cur.push(p);
  }
  if (cur.length >= 2) runs.push(cur);
  return { closed: false, runs };
}

/** A round badge over a building on the screen (`StructureBadges.onScreen`): its middle and its half-size in pixels. */
export interface BadgeSpot { x: number; y: number; r: number }

/** A name's line on the screen, lifted over every badge it would be written across: a ring round a map structure has the structure's badge just where its name goes. */
export function clearOfBadges(name: string, x: number, y: number, badges: readonly BadgeSpot[]): number {
  const half = (name.length * AREA_NAME.groundPx) / 4; // a bold letter is about half as wide as it is tall
  // from the lowest badge up, so a name lifted off one is held to the next above it
  for (const b of [...badges].sort((p, q) => q.y - p.y)) {
    if (Math.abs(b.x - x) < b.r + half && y > b.y - b.r - AREA_NAME.gapPx && y - AREA_NAME.groundPx < b.y + b.r) y = b.y - b.r - AREA_NAME.gapPx;
  }
  return y;
}

/** Each area's shape on the screen this frame. */
export function areaShapes(areas: readonly ShownArea[], project: GroundProjector, badges: readonly BadgeSpot[] = []): AreaShape[] {
  return areas.map((a) => {
    const points = areaEdge(a).map((p) => project(p.x, p.y));
    const wash = points.filter((p): p is ScreenPt => p !== null);
    // the name stands over the ring (its highest point on the screen), so it never covers what stands in it; none while the centre is behind the camera
    const centre = a.name === undefined || wash.length === 0 ? null : project(a.x, a.y);
    const label = centre === null ? undefined : { text: a.name!, x: centre.x, y: clearOfBadges(a.name!, centre.x, Math.min(...wash.map((p) => p.y)) - AREA_NAME.gapPx, badges) };
    return { id: a.id, wash: wash.length >= 3 ? wash : [], ...edgeRuns(points), ...(label === undefined ? {} : { label }) };
  });
}

/** The rectangle each ring's name takes on the screen, for what must not be drawn over it (render/markPointers.ts). A bold letter is taken at 0.6 of the type's height. */
export function ringNameBoxes(shapes: readonly AreaShape[]): { left: number; top: number; right: number; bottom: number }[] {
  const px = AREA_NAME.groundPx;
  return shapes.flatMap((s) => {
    if (s.label === undefined) return [];
    const half = (s.label.text.length * px * 0.6) / 2;
    return [{ left: s.label.x - half, top: s.label.y - px, right: s.label.x + half, bottom: s.label.y + px * 0.3 }];
  });
}

const NS = 'http://www.w3.org/2000/svg';
const pts = (p: readonly ScreenPt[]): string => p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ');

function el(tag: string, attrs: Record<string, string>): SVGElement {
  const e = document.createElementNS(NS, tag) as SVGElement;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}

/** The SVG's place: over the scene, under the Mesh (z-index 1, made first) and the Guard Area rings (z-index 2), and never in the pointer's way. */
const LAYER_STYLE = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;overflow:visible;display:none';

export class MissionAreaLayer {
  private readonly svg: SVGSVGElement;
  private list: readonly ShownArea[] = [];
  /** The shapes' structure as last built (ids, closed or the run count): the same structure moves the nodes, a new one rebuilds them. */
  private built = '';
  private nodes: SVGElement[] = [];
  private drawn = '';
  private labels: SVGElement[] = [];
  /** The badges over the map's structures this frame, which the names keep clear of (set by the app). */
  badges: () => readonly BadgeSpot[] = () => [];

  constructor(parent: HTMLElement) {
    this.svg = document.createElementNS(NS, 'svg') as SVGSVGElement;
    this.svg.id = 'mission-areas';
    this.svg.setAttribute('class', 'mission-areas-svg');
    this.svg.setAttribute('aria-hidden', 'true');
    this.svg.setAttribute('style', LAYER_STYLE);
    parent.append(this.svg);
  }

  /** Where the names stood at the last frame. */
  private names: ReturnType<typeof ringNameBoxes> = [];
  get nameBoxes(): ReturnType<typeof ringNameBoxes> { return this.names; }

  /** The areas to draw from now on (the mission's shown areas); an empty list clears the layer. */
  set(areas: readonly ShownArea[]): void {
    this.list = areas;
    this.svg.dataset['areas'] = areas.map((a) => a.id).join(',');
    if (areas.length === 0) this.clear();
  }

  get areas(): readonly ShownArea[] { return this.list; }

  /** Per frame: the areas projected through `project` and drawn. */
  frame(project: GroundProjector): void {
    if (this.list.length === 0) return;
    const shapes = areaShapes(this.list, project, this.badges());
    this.names = ringNameBoxes(shapes);
    this.paint(shapes);
  }

  private clear(): void {
    this.svg.style.display = 'none';
    this.svg.replaceChildren();
    this.nodes = [];
    this.built = '';
    this.drawn = '';
    this.labels = [];
    this.names = [];
  }

  private paint(shapes: readonly AreaShape[]): void {
    const structure = shapes.map((s) => `${s.id}:${s.wash.length > 0 ? 'w' : ''}${s.closed ? 'c' : s.runs.length}:${s.label?.text ?? ''}`).join('|');
    if (structure !== this.built) this.build(shapes, structure);
    // the same order the nodes were made in: washes, then halos, then lines
    const rows: string[] = [];
    for (const s of shapes) if (s.wash.length > 0) rows.push(pts(s.wash));
    for (let pass = 0; pass < 2; pass++) for (const s of shapes) for (const r of s.runs) rows.push(pts(r));
    const key = rows.join('|');
    if (key !== this.drawn) {
      this.drawn = key;
      rows.forEach((p, i) => this.nodes[i]?.setAttribute('points', p));
    }
    shapes.flatMap((s) => (s.label === undefined ? [] : [s.label])).forEach((l, i) => {
      this.labels[i]?.setAttribute('x', l.x.toFixed(1));
      this.labels[i]?.setAttribute('y', l.y.toFixed(1));
    });
    this.svg.style.display = this.nodes.length > 0 ? 'block' : 'none';
  }

  private build(shapes: readonly AreaShape[], structure: string): void {
    this.built = structure;
    this.drawn = '';
    const wash = el('g', { class: 'mission-area-wash', fill: AREA_COLOR, opacity: String(AREA_GROUND.wash) });
    const halo = el('g', { class: 'mission-area-halo', fill: 'none', stroke: AREA_HALO, 'stroke-width': String(AREA_GROUND.haloPx), 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    const line = el('g', { class: 'mission-area-line', fill: 'none', stroke: AREA_COLOR, 'stroke-width': String(AREA_GROUND.linePx), 'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity: String(AREA_GROUND.line) });
    const washes = shapes.filter((s) => s.wash.length > 0).map((s) => el('polygon', { class: 'mission-area-wash__disc', 'data-area': s.id }));
    const edge = (cls: string): SVGElement[] => shapes.flatMap((s) => s.runs.map(() => el(s.closed ? 'polygon' : 'polyline', { class: cls, 'data-area': s.id })));
    const halos = edge('mission-area-halo__ring');
    const lines = edge('mission-area-line__ring');
    wash.append(...washes);
    halo.append(...halos);
    line.append(...lines);
    this.labels = shapes.flatMap((s) => {
      if (s.label === undefined) return [];
      const text = el('text', { class: 'mission-area-name__text', 'data-area': s.id });
      text.textContent = s.label.text;
      return [text];
    });
    // the names go last, over every ring; the halo is the text's own stroke, painted under its fill
    const names = el('g', { class: 'mission-area-name', fill: AREA_NAME.color, stroke: AREA_HALO, 'stroke-width': String(AREA_NAME.haloPx), 'paint-order': 'stroke', 'stroke-linejoin': 'round', 'text-anchor': 'middle', 'font-size': String(AREA_NAME.groundPx), 'font-weight': '700', 'font-family': 'sans-serif' });
    names.append(...this.labels);
    this.svg.replaceChildren(wash, halo, line, ...(this.labels.length > 0 ? [names] : []));
    this.nodes = [...washes, ...halos, ...lines];
  }

  /** QA: the rings drawn now, each with its id and its edge's point count. */
  get shown(): { id: string; points: number }[] {
    return [...this.svg.querySelectorAll('.mission-area-line__ring')].map((p) => ({ id: p.getAttribute('data-area') ?? '', points: (p.getAttribute('points') ?? '').split(' ').filter(Boolean).length }));
  }
}
