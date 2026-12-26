// The line-target cursor (FI-6a-10): what a line power shows while it is aimed. A screen-space SVG over the scene, like the Guard Area outlines (ui/zoneRings.ts) and the power ring
// (ui/powerUi.ts); its looks are the `.line-cursor-svg` rules in styles.css. The app works out the drag in world units (packages/client/src/ui/lineTarget.ts), projects every point and
// hands the screen points over; this file only lays them out. No game logic here.
//
// What it reads as, in the order a player meets it:
//   - armed, before the press: the start marker under the pointer (where a press puts A);
//   - dragging: A, the run's track to B with an arrowhead (the direction it is flown or built), and the footprint of each effect that lands on it (the Comet's six blasts, sized by
//     the weapon's radius), so the spacing and the gaps between them show before the release;
//   - near the cap: an arc of the longest reach about A; past it, B stops on the arc with a stop bar and a MAX LENGTH tag, and a dashed tail runs on to where the pointer really is.
//   - a power with a length rule (the Strike Corridor, `LineRule`): under the shortest line, a dashed circle about A and TOO SHORT; past a cap that refuses, the line turns red and the
//     tag says TOO LONG. Either way the release sends nothing. Its bombs overlap, so the strip they cover is drawn as one band, and chevrons behind A show the side the aircraft come in.
// Colours: the track is the order colour (the same light blue as the other drawn previews), the footprints are the 2050 accent (where the power hits), the cap is the warning amber.
export interface ScreenPoint { x: number; y: number }

/** One effect on the line: its centre on the screen and, when it has a radius, its ground circle projected (else it is drawn as a point). */
export interface LineCursorDrop { centre: ScreenPoint; ring: readonly ScreenPoint[] }

export interface LineCursorShape {
  /** 'hover': armed, nothing pressed yet (`from` is the pointer, the rest is ignored); 'drag': the line from the press to `to`. */
  phase: 'hover' | 'drag';
  from: ScreenPoint;
  to: ScreenPoint;
  /** False when the line cannot be fired (nothing drawn yet that the sim would accept). */
  valid: boolean;
  /** The pointer is past the longest line: `to` is held on the cap and `pointer` is where the pointer really is. */
  clamped: boolean;
  pointer: ScreenPoint | null;
  /** The effects along the line, A first. Empty for a power that marks nothing. */
  drops: readonly LineCursorDrop[];
  /** A piece of the cap circle about A near B, shown once the line nears the cap (empty otherwise); `reach` is how much of the cap the line uses, 0..1. */
  reach: readonly ScreenPoint[];
  reachShare: number;
  /** Why the line would be refused (`lineCheck`): 'short' (under the power's minimum) or 'long' (past a cap that refuses rather than clamps). Absent: nothing to say. */
  fault?: 'short' | 'long' | null;
  /** The outline of the strip the run bombs (the Strike Corridor: its bombs overlap into one band), drawn in place of each footprint. */
  strip?: readonly ScreenPoint[];
  /** The circle of the shortest line about A, drawn while the line is shorter than it. */
  minRing?: readonly ScreenPoint[];
  /** Aircraft fly the line in from behind A: chevrons on the track's extension behind A point the way they come. */
  approach?: boolean;
  /** Where the chevrons start behind A (the strip's rear edge, so they sit clear of it); absent: just behind A. */
  approachFrom?: ScreenPoint | null;
}

const NS = 'http://www.w3.org/2000/svg';
/** The arc starts to show at this share of the cap and is fully drawn at the cap. */
const REACH_FROM = 0.8;
const ARROW_LEN = 12;
const ARROW_SPREAD = 0.55; // radians either side of the track
const STOP_HALF = 9;
/** The tag past a clamping cap; a refused line says why instead. */
const TAG_TEXT = 'MAX LENGTH';
const TAG_FOR: Record<'short' | 'long', string> = { short: 'TOO SHORT', long: 'TOO LONG' };
/** The approach chevrons behind A: how many, how far apart on the screen, and their half-width. */
const CHEVRONS = 3;
const CHEVRON_STEP = 16;
const CHEVRON_FIRST = 22;
const CHEVRON_HALF = 7;
const TAG_GAP = 20;
/** The tag keeps this far from the screen's edges and the HUD panels. */
const EDGE = 8;

const f = (n: number): string => n.toFixed(1);
const pts = (list: readonly ScreenPoint[]): string => list.map((p) => `${f(p.x)},${f(p.y)}`).join(' ');

function el<K extends keyof SVGElementTagNameMap>(tag: K, cls: string, parent: SVGElement): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  e.setAttribute('class', cls);
  parent.append(e);
  return e;
}

export class LineCursor {
  private readonly svg: SVGSVGElement;
  private readonly reach: SVGPolylineElement;
  private readonly tailHalo: SVGLineElement;
  private readonly tail: SVGLineElement;
  private readonly tailEnd: SVGCircleElement;
  private readonly minRing: SVGPolygonElement;
  private readonly stripHalo: SVGPolygonElement;
  private readonly strip: SVGPolygonElement;
  private readonly approachHalo: SVGPathElement;
  private readonly approach: SVGPathElement;
  private readonly trackHalo: SVGLineElement;
  private readonly drops: SVGGElement;
  private readonly track: SVGLineElement;
  private readonly dots: SVGGElement;
  private readonly headHalo: SVGPathElement;
  private readonly head: SVGPathElement;
  private readonly startHalo: SVGCircleElement;
  private readonly start: SVGCircleElement;
  private readonly startDot: SVGCircleElement;
  private readonly tag: SVGGElement;
  private readonly tagBox: SVGRectElement;
  private readonly tagText: SVGTextElement;
  private tagSize: { text: string; w: number; h: number } | null = null;
  private key = '';
  private last: LineCursorShape | null = null;

  constructor(parent: HTMLElement) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.id = 'line-cursor';
    this.svg.setAttribute('class', 'line-cursor-svg');
    this.svg.setAttribute('aria-hidden', 'true');
    this.svg.style.display = 'none';
    // back to front: the reach arc and the tail under everything, the footprints under the track, the ends on top
    this.reach = el('polyline', 'lc-reach', this.svg);
    this.tailHalo = el('line', 'lc-halo lc-tail-halo', this.svg);
    this.tail = el('line', 'lc-tail', this.svg);
    this.tailEnd = el('circle', 'lc-tail-end', this.svg);
    this.tailEnd.setAttribute('r', '4');
    this.minRing = el('polygon', 'lc-min', this.svg);
    this.stripHalo = el('polygon', 'lc-strip-halo', this.svg);
    this.strip = el('polygon', 'lc-strip', this.svg);
    this.approachHalo = el('path', 'lc-halo lc-approach-halo', this.svg);
    this.approach = el('path', 'lc-approach', this.svg);
    this.trackHalo = el('line', 'lc-halo lc-track-halo', this.svg);
    this.drops = el('g', 'lc-drops', this.svg);
    this.track = el('line', 'lc-track', this.svg);
    this.dots = el('g', 'lc-dots', this.svg);
    this.headHalo = el('path', 'lc-halo lc-head-halo', this.svg);
    this.head = el('path', 'lc-head', this.svg);
    this.startHalo = el('circle', 'lc-halo lc-start-halo', this.svg);
    this.start = el('circle', 'lc-start', this.svg);
    this.startDot = el('circle', 'lc-start-dot', this.svg);
    this.startHalo.setAttribute('r', '8');
    this.start.setAttribute('r', '8');
    this.startDot.setAttribute('r', '2.5');
    this.tag = el('g', 'lc-tag', this.svg);
    this.tagBox = el('rect', 'lc-tag-box', this.tag);
    this.tagText = el('text', 'lc-tag-text', this.tag);
    this.tagText.setAttribute('text-anchor', 'middle');
    this.tagText.setAttribute('dominant-baseline', 'central');
    parent.append(this.svg);
  }

  /** Draws the cursor, or hides the layer for null. */
  show(shape: LineCursorShape | null): void {
    if (shape === null) {
      if (this.key !== '') { this.key = ''; this.last = null; this.svg.style.display = 'none'; }
      return;
    }
    const key = [shape.phase, shape.valid, shape.clamped, shape.fault ?? '', shape.approach === true, pts([shape.from, shape.to]), shape.pointer === null ? '' : pts([shape.pointer]), shape.drops.map((d) => pts([d.centre]) + d.ring.length).join(';'), pts(shape.reach), shape.reachShare.toFixed(2), pts(shape.strip ?? []), pts(shape.minRing ?? [])].join('|');
    if (key === this.key) return;
    this.key = key;
    this.last = shape;
    const drawing = shape.phase === 'drag';
    const len = Math.hypot(shape.to.x - shape.from.x, shape.to.y - shape.from.y);
    const hasLine = drawing && len >= 1;
    const fault = drawing ? shape.fault ?? null : null;
    this.svg.setAttribute('class', `line-cursor-svg ${drawing ? 'is-drag' : 'is-hover'}${shape.clamped && hasLine ? ' is-clamped' : ''}${shape.valid ? '' : ' is-invalid'}${fault === null ? '' : ` is-${fault}`}`);

    // the shortest line, while the drag is under it: a dashed circle about A the release must clear
    const minRing = drawing && fault === 'short' ? shape.minRing ?? [] : [];
    this.setVisible([this.minRing], minRing.length >= 3);
    if (minRing.length >= 3) this.minRing.setAttribute('points', pts(minRing));

    // the bombed strip, under the track
    const strip = hasLine ? shape.strip ?? [] : [];
    this.setVisible([this.stripHalo, this.strip], strip.length >= 3);
    if (strip.length >= 3) { const p = pts(strip); this.stripHalo.setAttribute('points', p); this.strip.setAttribute('points', p); }

    // the approach: chevrons behind A on the track's extension, pointing along the run (the aircraft come in from that side)
    const approach = hasLine && shape.approach === true;
    this.setVisible([this.approachHalo, this.approach], approach);
    if (approach) {
      const ux = (shape.to.x - shape.from.x) / len;
      const uy = (shape.to.y - shape.from.y) / len;
      const clear = shape.approachFrom ? Math.hypot(shape.approachFrom.x - shape.from.x, shape.approachFrom.y - shape.from.y) + CHEVRON_HALF + 4 : 0;
      const first = Math.max(CHEVRON_FIRST, clear);
      let d = '';
      for (let i = 0; i < CHEVRONS; i++) {
        const back = first + i * CHEVRON_STEP;
        const tip = { x: shape.from.x - ux * back, y: shape.from.y - uy * back };
        const base = { x: tip.x - ux * CHEVRON_HALF, y: tip.y - uy * CHEVRON_HALF };
        d += `M${f(base.x - uy * CHEVRON_HALF)},${f(base.y + ux * CHEVRON_HALF)} L${f(tip.x)},${f(tip.y)} L${f(base.x + uy * CHEVRON_HALF)},${f(base.y - ux * CHEVRON_HALF)} `;
      }
      this.approach.setAttribute('d', d.trim());
      this.approachHalo.setAttribute('d', d.trim());
    }

    // A: the start marker (under the pointer while armed)
    for (const c of [this.startHalo, this.start, this.startDot]) { c.setAttribute('cx', f(shape.from.x)); c.setAttribute('cy', f(shape.from.y)); }

    // the track and its arrowhead
    this.setVisible([this.trackHalo, this.track, this.headHalo, this.head], hasLine);
    if (hasLine) {
      for (const l of [this.trackHalo, this.track]) this.setLine(l, shape.from, shape.to);
      const ux = (shape.to.x - shape.from.x) / len;
      const uy = (shape.to.y - shape.from.y) / len;
      const arm = (s: number): ScreenPoint => {
        const c = Math.cos(ARROW_SPREAD * s);
        const n = Math.sin(ARROW_SPREAD * s);
        return { x: shape.to.x - (ux * c - uy * n) * ARROW_LEN, y: shape.to.y - (uy * c + ux * n) * ARROW_LEN };
      };
      const l = arm(1);
      const r = arm(-1);
      let d = `M${f(l.x)},${f(l.y)} L${f(shape.to.x)},${f(shape.to.y)} L${f(r.x)},${f(r.y)}`;
      // past the cap the end is a stop: a bar across the track at B
      if (shape.clamped) d += ` M${f(shape.to.x - uy * STOP_HALF)},${f(shape.to.y + ux * STOP_HALF)} L${f(shape.to.x + uy * STOP_HALF)},${f(shape.to.y - ux * STOP_HALF)}`;
      this.head.setAttribute('d', d);
      this.headHalo.setAttribute('d', d);
    }

    // the footprints and their centres
    this.setDrops(hasLine ? shape.drops : []);

    // the cap: the arc of the longest reach, then past it the tail to the pointer and the tag
    const showReach = hasLine && shape.reach.length >= 2 && shape.reachShare >= REACH_FROM;
    this.setVisible([this.reach], showReach);
    if (showReach) {
      this.reach.setAttribute('points', pts(shape.reach));
      this.reach.style.opacity = shape.clamped ? '' : f(0.35 + (0.65 * (shape.reachShare - REACH_FROM)) / (1 - REACH_FROM));
    }
    const tail = hasLine && shape.clamped && shape.pointer !== null;
    this.setVisible([this.tailHalo, this.tail, this.tailEnd], tail);
    if (tail && shape.pointer !== null) {
      for (const l of [this.tailHalo, this.tail]) this.setLine(l, shape.to, shape.pointer);
      this.tailEnd.setAttribute('cx', f(shape.pointer.x));
      this.tailEnd.setAttribute('cy', f(shape.pointer.y));
    }
    // the tag: why a refused line is refused, else MAX LENGTH at a clamping cap
    const tagText = fault !== null && drawing ? TAG_FOR[fault] : tail ? TAG_TEXT : null;
    this.setVisible([this.tag], tagText !== null);
    if (tagText !== null) this.placeTag(shape, tagText);
    this.svg.style.display = 'block';
  }

  private setLine(l: SVGLineElement, a: ScreenPoint, b: ScreenPoint): void {
    l.setAttribute('x1', f(a.x));
    l.setAttribute('y1', f(a.y));
    l.setAttribute('x2', f(b.x));
    l.setAttribute('y2', f(b.y));
  }

  private setVisible(list: readonly SVGElement[], on: boolean): void {
    for (const e of list) e.style.display = on ? '' : 'none';
  }

  /** One footprint pair (a halo under the outline) and one centre dot per drop; spare elements from a longer list are hidden, not removed. */
  private setDrops(drops: readonly LineCursorDrop[]): void {
    while (this.dots.childElementCount < drops.length) {
      el('polygon', 'lc-drop-halo', this.drops);
      el('polygon', 'lc-drop', this.drops);
      const dot = el('circle', 'lc-drop-dot', this.dots);
      dot.setAttribute('r', '2.5');
    }
    const rings = this.drops.children;
    const dots = this.dots.children;
    for (let i = 0; i < dots.length; i++) {
      const d = drops[i];
      const halo = rings[i * 2] as SVGPolygonElement;
      const ring = rings[i * 2 + 1] as SVGPolygonElement;
      const dot = dots[i] as SVGCircleElement;
      if (d === undefined) { this.setVisible([halo, ring, dot], false); continue; }
      const hasRing = d.ring.length >= 3;
      this.setVisible([halo, ring], hasRing);
      dot.style.display = '';
      if (hasRing) { const p = pts(d.ring); halo.setAttribute('points', p); ring.setAttribute('points', p); }
      dot.setAttribute('cx', f(d.centre.x));
      dot.setAttribute('cy', f(d.centre.y));
      dot.setAttribute('class', hasRing ? 'lc-drop-dot' : 'lc-drop-dot is-point');
    }
  }

  /**
   * The MAX LENGTH tag beside B, off the track so neither the line nor the pointer covers it: on the side that faces up the screen, else the other side, else slid back along the
   * track towards A, whichever first lies wholly on the open screen (inside the layer and clear of the HUD panels over it). B is often at a screen edge when the cap is reached (the
   * camera edge-scrolls during a long drag), so the first choice alone would put the tag off the screen or under the control bar.
   */
  private placeTag(shape: LineCursorShape, text: string): void {
    if (this.tagSize === null || this.tagSize.text !== text) {
      this.tagText.textContent = text;
      let w = text.length * 7.6 + 16;
      try { const b = this.tagText.getBBox(); if (b.width > 0) w = b.width + 16; } catch { /* not laid out yet: the estimate stands */ }
      this.tagSize = { text, w: Math.round(w), h: 20 };
    }
    const { w, h } = this.tagSize;
    const dx = shape.to.x - shape.from.x;
    const dy = shape.to.y - shape.from.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    let nx = -uy;
    let ny = ux;
    if (ny > 0) { nx = -nx; ny = -ny; }
    // far enough off the track that the box's corner clears it, whatever the track's angle
    const off = TAG_GAP + Math.abs(nx) * (w / 2) + Math.abs(ny) * (h / 2);
    const open = this.openArea();
    const fits = (x: number, y: number): boolean => {
      const x0 = x - w / 2;
      const y0 = y - h / 2;
      if (x0 < open.x0 || y0 < open.y0 || x0 + w > open.x1 || y0 + h > open.y1) return false;
      return !open.panels.some((p) => x0 < p.x1 && x0 + w > p.x0 && y0 < p.y1 && y0 + h > p.y0);
    };
    let cx = shape.to.x + nx * off;
    let cy = shape.to.y + ny * off;
    search: for (const back of [0, w * 0.75, w * 1.5, w * 2.5]) {
      if (back > len) break;
      for (const side of [1, -1]) {
        const x = shape.to.x + nx * off * side - ux * back;
        const y = shape.to.y + ny * off * side - uy * back;
        if (fits(x, y)) { cx = x; cy = y; break search; }
      }
    }
    // nothing fits (a tiny window): keep it on the screen at least
    cx = Math.min(Math.max(cx, open.x0 + w / 2), Math.max(open.x0 + w / 2, open.x1 - w / 2));
    cy = Math.min(Math.max(cy, open.y0 + h / 2), Math.max(open.y0 + h / 2, open.y1 - h / 2));
    this.tagBox.setAttribute('x', f(cx - w / 2));
    this.tagBox.setAttribute('y', f(cy - h / 2));
    this.tagBox.setAttribute('width', String(w));
    this.tagBox.setAttribute('height', String(h));
    this.tagText.setAttribute('x', f(cx));
    this.tagText.setAttribute('y', f(cy + 0.5));
  }

  /**
   * Where the tag may go, in the layer's coordinates: the layer inset by `EDGE`, less the HUD panels that sit over it (its siblings that are drawn and smaller than the screen: the
   * control bar, the power shortcuts, the banner, the top bars). Read only when the tag is placed, which is only while the drag is past the cap.
   */
  private openArea(): { x0: number; y0: number; x1: number; y1: number; panels: { x0: number; y0: number; x1: number; y1: number }[] } {
    const box = this.svg.getBoundingClientRect();
    const panels: { x0: number; y0: number; x1: number; y1: number }[] = [];
    for (const e of this.svg.parentElement?.children ?? []) {
      if (e === this.svg) continue;
      const r = e.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || (r.width >= box.width - 1 && r.height >= box.height - 1)) continue;
      panels.push({ x0: r.left - box.left - EDGE, y0: r.top - box.top - EDGE, x1: r.right - box.left + EDGE, y1: r.bottom - box.top + EDGE });
    }
    return { x0: EDGE, y0: EDGE, x1: box.width - EDGE, y1: box.height - EDGE, panels };
  }

  /** QA: what is on screen: the phase, the screen ends, whether the line is held at the cap, and how many effects are marked. */
  get shown(): { phase: 'hover' | 'drag'; from: ScreenPoint; to: ScreenPoint; clamped: boolean; drops: number; reach: boolean; valid: boolean; fault: 'short' | 'long' | null; tag: string | null; strip: boolean; approach: boolean } | null {
    const s = this.last;
    if (s === null || this.svg.style.display === 'none') return null;
    const on = (e: SVGElement): boolean => e.style.display !== 'none' && s.phase === 'drag';
    return {
      phase: s.phase, from: { ...s.from }, to: { ...s.to }, clamped: s.clamped, drops: s.phase === 'drag' ? s.drops.length : 0, reach: on(this.reach),
      valid: s.valid, fault: s.phase === 'drag' ? s.fault ?? null : null, tag: on(this.tag) ? this.tagText.textContent : null, strip: on(this.strip), approach: on(this.approach),
    };
  }
}
