// Edge pointers to a mission's marks while the radar is offline. A mark is a ring on the ground and the same ring on the radar (missionAreas.ts, ui/minimap.ts); with no radar, a ring
// off the screen gives no direction at all. A small arrow at the edge of the view then points along the ground to it, with its name, and goes once the ring is in view or the radar
// is back. It is kept quiet: it never pulses, it takes no click, and there are at most `POINTER.most`, one per name (any of five "Truck pool" rings will do) and one per direction (a
// nearer mark speaks for a farther one behind it). It stops short of the HUD's plates, so an arrow is never under the objectives panel.
// The arithmetic is pure (`markPointers`); the layer only draws what it returns, a screen-space SVG like the rings.
import { AREA_COLOR, AREA_NAME, areaEdge, pointedAreas, type ShownArea } from '../ui/theme2050/campaign/areas';
import type { GroundProjector, ScreenPt } from './missionAreas';

/** A rectangle on the screen, in CSS pixels. */
export interface Box { left: number; top: number; right: number; bottom: number }

/** The arrow's half length and half width, its dark edge, its name's size, how far its middle stays from the view's edge and from a plate, and how close two may stand, and how it slides off a ring's name, in screen units (1 at 1080p). */
export const POINTER = { long: 11, wide: 9, haloPx: 3.5, namePx: AREA_NAME.groundPx, inset: 24, gap: 20, most: 3, apartX: 130, apartY: 44, labelGap: 8, slideStep: 8, slideMost: 240 } as const;

/** The dark edge of the arrow and of its name: denser than the rings' (`AREA_HALO`), since a pointer lies over roofs and snow with no ring to say where it is. */
const HALO = 'rgba(8, 9, 10, 0.85)';

export type PointerSide = 'left' | 'right' | 'top' | 'bottom';
export interface MarkPointer {
  /** The marks it stands for: their name, or '' for the unnamed ones. */
  key: string;
  /** The mark it points to (the nearest of its name). */
  id: string;
  x: number;
  y: number;
  /** Radians on the screen: 0 points right, a quarter turn points down. */
  angle: number;
  /** What it stands against: an edge of the view, or a plate on that side of it. */
  side: PointerSide;
  name?: string;
}

export interface PointerView {
  /** A world point at the ground's own height, on the screen (missionAreas.ts `groundProjector`). */
  project: GroundProjector;
  /** The same with every point at the height of `look`: a straight line on the ground is then a straight line on the screen, whatever hills lie between. */
  flat: GroundProjector;
  /** The ground point in the middle of the view. */
  look: { x: number; y: number };
  /** The part of the screen the battlefield shows in (the view above the bar). */
  field: Box;
  /** The HUD's plates over the field. */
  plates: readonly Box[];
  /** The rings' names as drawn (`ringNameBoxes`, render/missionAreas.ts): a pointer slides along its edge rather than cover one. */
  names?: readonly Box[];
  /** Pixels per screen unit: 1 at 1080p and below. */
  unit: number;
}

const inside = (p: ScreenPt, b: Box): boolean => p.x >= b.left && p.x <= b.right && p.y >= b.top && p.y <= b.bottom;
const grown = (b: Box, by: number): Box => ({ left: b.left - by, top: b.top - by, right: b.right + by, bottom: b.bottom + by });

/** A mark is in view when its middle, or a quarter of its ring, shows on the field and not behind a plate. */
export function markInView(a: ShownArea, v: Pick<PointerView, 'project' | 'field' | 'plates'>): boolean {
  const shows = (x: number, y: number): boolean => { const p = v.project(x, y); return p !== null && inside(p, v.field) && !v.plates.some((b) => inside(p, b)); };
  if (shows(a.x, a.y)) return true;
  const edge = areaEdge(a);
  return edge.filter((p) => shows(p.x, p.y)).length * 4 >= edge.length;
}

/** Where a line from `from` along `dir` stops: at the edge of `field`, or at the first plate it meets (a plate `from` is already behind is not in its way). */
export function edgeSpot(from: ScreenPt, dir: ScreenPt, field: Box, plates: readonly Box[]): { x: number; y: number; side: PointerSide } | null {
  if (!inside(from, field) || Math.hypot(dir.x, dir.y) < 1e-6) return null;
  const toX = dir.x > 0 ? (field.right - from.x) / dir.x : dir.x < 0 ? (field.left - from.x) / dir.x : Infinity;
  const toY = dir.y > 0 ? (field.bottom - from.y) / dir.y : dir.y < 0 ? (field.top - from.y) / dir.y : Infinity;
  const sideX: PointerSide = dir.x > 0 ? 'right' : 'left';
  const sideY: PointerSide = dir.y > 0 ? 'bottom' : 'top';
  let best = toX <= toY ? { t: toX, side: sideX } : { t: toY, side: sideY };
  for (const b of plates) {
    if (inside(from, b)) continue;
    // the line's stretch between the plate's two sides, on each axis; it meets the plate where both stretches have begun and neither has ended
    const span = (at: number, d: number, lo: number, hi: number): [number, number] => (d === 0 ? (at >= lo && at <= hi ? [-Infinity, Infinity] : [Infinity, -Infinity]) : d > 0 ? [(lo - at) / d, (hi - at) / d] : [(hi - at) / d, (lo - at) / d]);
    const [x0, x1] = span(from.x, dir.x, b.left, b.right);
    const [y0, y1] = span(from.y, dir.y, b.top, b.bottom);
    const t = Math.max(x0, y0);
    if (t < 0 || t > Math.min(x1, y1) || t >= best.t) continue;
    best = { t, side: x0 >= y0 ? sideX : sideY };
  }
  return { x: from.x + dir.x * best.t, y: from.y + dir.y * best.t, side: best.side };
}

/** The pointers to draw this frame, nearest mark first. */
export function markPointers(areas: readonly ShownArea[], v: PointerView): MarkPointer[] {
  const from = v.flat(v.look.x, v.look.y);
  if (from === null) return [];
  const field = grown(v.field, -POINTER.inset * v.unit);
  const plates = v.plates.map((b) => grown(b, POINTER.gap * v.unit));
  const away = (a: ShownArea): number => Math.hypot(a.x - v.look.x, a.y - v.look.y);
  const byName = new Map<string, ShownArea[]>();
  for (const a of pointedAreas(areas)) byName.set(a.name ?? '', [...(byName.get(a.name ?? '') ?? []), a]);
  const nearest = [...byName].filter(([, all]) => !all.some((a) => markInView(a, v)))
    .map(([key, all]) => ({ key, a: all.reduce((x, y) => (away(y) < away(x) ? y : x)) })).sort((x, y) => away(x.a) - away(y.a));
  const out: MarkPointer[] = [];
  for (const { key, a } of nearest) {
    if (out.length >= POINTER.most) break;
    // a step along the ground towards the mark, short enough to stay in front of the camera when the mark itself is behind it
    const step = Math.min(1, 50 / Math.max(1, away(a)));
    const to = v.flat(v.look.x + (a.x - v.look.x) * step, v.look.y + (a.y - v.look.y) * step);
    if (to === null) continue;
    const dir = { x: to.x - from.x, y: to.y - from.y };
    const at = edgeSpot(from, dir, field, plates);
    if (at === null) continue;
    const pointer = clearOfNames({ key, id: a.id, ...at, angle: Math.atan2(dir.y, dir.x), ...(a.name === undefined ? {} : { name: a.name }) }, v);
    if (out.some((p) => Math.abs(p.x - pointer.x) < POINTER.apartX * v.unit && Math.abs(p.y - pointer.y) < POINTER.apartY * v.unit)) continue;
    out.push(pointer);
  }
  return out;
}

const overlaps = (a: Box, b: Box): boolean => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** What a pointer covers: its arrow, and its name's line when it has one. */
export function pointerBoxes(p: MarkPointer, v: Pick<PointerView, 'field' | 'plates' | 'unit'>): Box[] {
  const r = POINTER.long * v.unit;
  const arrow = { left: p.x - r, top: p.y - r, right: p.x + r, bottom: p.y + r };
  if (p.name === undefined) return [arrow];
  const font = POINTER.namePx * v.unit;
  const w = p.name.length * font * 0.6;
  const spot = labelSpot(p, v);
  const left = spot.anchor === 'start' ? spot.x : spot.anchor === 'end' ? spot.x - w : spot.x - w / 2;
  return [arrow, { left, top: spot.y - font, right: left + w, bottom: spot.y + font * 0.3 }];
}

/** The pointer, or when it would cover a ring's name, the nearest place along its edge where it does not (and is still on the field, off the plates). With none in reach it stays. */
function clearOfNames(p: MarkPointer, v: PointerView): MarkPointer {
  const names = v.names ?? [];
  const covers = (q: MarkPointer): boolean => pointerBoxes(q, v).some((b) => names.some((n) => overlaps(b, n)));
  if (!covers(p)) return p;
  const field = grown(v.field, -POINTER.inset * v.unit);
  const fits = (q: MarkPointer): boolean => inside(q, field) && !pointerBoxes(q, v).some((b) => v.plates.some((plate) => overlaps(b, plate)));
  const along = p.side === 'left' || p.side === 'right' ? 'y' : 'x';
  for (let by = POINTER.slideStep; by <= POINTER.slideMost; by += POINTER.slideStep) {
    for (const sign of [1, -1]) {
      const q = { ...p, [along]: p[along] + sign * by * v.unit };
      if (!covers(q) && fits(q)) return q;
    }
  }
  return p;
}

/** Where a pointer's name goes: on the field's side of the arrow, slid along the edge when it would run off the field or under a plate. */
export function labelSpot(p: MarkPointer, v: Pick<PointerView, 'field' | 'plates' | 'unit'>): { x: number; y: number; anchor: 'start' | 'middle' | 'end' } {
  const off = (POINTER.long + POINTER.labelGap) * v.unit;
  const font = POINTER.namePx * v.unit;
  const drop = font * 0.35;
  if (p.side === 'left') return { x: p.x + off, y: p.y + drop, anchor: 'start' };
  if (p.side === 'right') return { x: p.x - off, y: p.y + drop, anchor: 'end' };
  const y = p.side === 'top' ? p.y + off + font * 0.7 : p.y - off;
  const w = (p.name ?? '').length * font * 0.6;
  const clear = (left: number): boolean => left >= v.field.left && left + w <= v.field.right && !v.plates.some((b) => left < b.right && left + w > b.left && y > b.top && y - font < b.bottom);
  if (clear(p.x - w / 2)) return { x: p.x, y, anchor: 'middle' };
  const edge = POINTER.wide * v.unit;
  return clear(p.x - edge) ? { x: p.x - edge, y, anchor: 'start' } : { x: p.x + edge, y, anchor: 'end' };
}

/** The HUD's plates over the battlefield, by what the 2050 shell calls them: the match line, the objectives or tip panel, the music buttons, the powers, Rank, the timers. */
export const PLATE_SELECTORS = ['#sh-hudtop', '.ch-panel__plate', '.ch-pill', '.sh-tips > *', '#music-player', '#pw-shortcuts', '#pw-promo-btn', '.pw-timer', '#toast'] as const;

/** The bar's and the plates' rectangles, measured from the overlay's own corner; one that is not showing has no size and is left out. */
export function hudBoxes(root: HTMLElement): { barTop: number | null; plates: Box[] } {
  const o = root.getBoundingClientRect();
  const box = (e: Element): Box | null => { const r = e.getBoundingClientRect(); return r.width < 1 || r.height < 1 ? null : { left: r.left - o.left, top: r.top - o.top, right: r.right - o.left, bottom: r.bottom - o.top }; };
  const bar = root.querySelector('#controlbar');
  return { barTop: bar === null ? null : box(bar)?.top ?? null, plates: [...document.querySelectorAll(PLATE_SELECTORS.join(','))].map(box).filter((b): b is Box => b !== null) };
}

const NS = 'http://www.w3.org/2000/svg';
const svgEl = <T extends SVGElement>(tag: string, attrs: Record<string, string>): T => {
  const e = document.createElementNS(NS, tag) as T;
  for (const [k, val] of Object.entries(attrs)) e.setAttribute(k, val);
  return e;
};
/** The arrow, pointing right, in screen units: a head with a notched tail, so its direction reads at this size. */
const ARROW = `M${POINTER.long} 0L${-POINTER.long * 0.75} ${-POINTER.wide}L${-POINTER.long * 0.35} 0L${-POINTER.long * 0.75} ${POINTER.wide}Z`;

export class MarkPointerLayer {
  private readonly svg: SVGSVGElement;
  private readonly nodes = new Map<string, { g: SVGElement; arrow: SVGElement; text: SVGElement | null }>();
  private list: readonly MarkPointer[] = [];

  constructor(parent: HTMLElement) {
    this.svg = svgEl<SVGSVGElement>('svg', { id: 'mark-pointers', class: 'mark-pointers-svg', 'aria-hidden': 'true', style: 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:2;overflow:visible' });
    parent.append(this.svg);
  }

  /** The pointers drawn now (QA and tests). */
  get shown(): readonly MarkPointer[] { return this.list; }

  /** Draws these pointers and fades the others out; with none ever drawn, nothing is made. */
  show(pointers: readonly MarkPointer[], v: Pick<PointerView, 'field' | 'plates' | 'unit'>): void {
    this.list = pointers;
    for (const [key, n] of this.nodes) if (!pointers.some((p) => p.key === key)) n.g.style.opacity = '0';
    for (const p of pointers) {
      const n = this.nodes.get(p.key) ?? this.make(p);
      n.g.style.opacity = '1';
      n.arrow.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${((p.angle * 180) / Math.PI).toFixed(1)}) scale(${v.unit.toFixed(2)})`);
      if (n.text === null) continue;
      const at = labelSpot(p, v);
      n.text.setAttribute('x', at.x.toFixed(1));
      n.text.setAttribute('y', at.y.toFixed(1));
      n.text.setAttribute('text-anchor', at.anchor);
      n.text.setAttribute('font-size', (POINTER.namePx * v.unit).toFixed(1));
      n.text.setAttribute('stroke-width', (POINTER.haloPx * v.unit).toFixed(1));
    }
  }

  /** None: the radar is on, or the mission has no marks (the usual case, so it costs nothing when nothing was shown). */
  clear(): void {
    if (this.nodes.size === 0) return;
    this.list = [];
    this.nodes.clear();
    this.svg.replaceChildren();
  }

  private make(p: MarkPointer): { g: SVGElement; arrow: SVGElement; text: SVGElement | null } {
    const g = svgEl('g', { class: 'mark-pointer', 'data-mark': p.id, style: 'opacity:0;transition:opacity 150ms ease-out' });
    const halo = { stroke: HALO, 'paint-order': 'stroke', 'stroke-linejoin': 'round' };
    const arrow = svgEl('path', { class: 'mark-pointer__arrow', d: ARROW, fill: AREA_COLOR, 'stroke-width': String(POINTER.haloPx), ...halo });
    g.append(arrow);
    let text: SVGElement | null = null;
    if (p.name !== undefined) {
      text = svgEl('text', { class: 'mark-pointer__name', fill: AREA_NAME.color, 'font-weight': '700', 'font-family': 'sans-serif', ...halo });
      text.textContent = p.name;
      g.append(text);
    }
    this.svg.append(g);
    const n = { g, arrow, text };
    this.nodes.set(p.key, n);
    return n;
  }
}
