// The Guard Area outlines (the 2050 game): the circle being dragged out, and the circles the selected units are guarding. A screen-space SVG over the scene, like the power ring
// (ui/powerUi.ts): the app projects each circle's ground points and hands over the screen points. No game logic here.
// The guided first game's rings (kind `coach`) use the same layer, each with a pointer over its far edge: an arrowhead that says "this one" where a ring alone could read as an area.
// While the same rings stay up their nodes are kept and only moved, so the coach ring's motion (styles.css) runs on through a camera move instead of starting over every frame.
export type ZoneRingKind = 'preview' | 'active' | 'coach';
export interface ZoneRing { kind: ZoneRingKind; points: readonly { x: number; y: number }[] }

const NS = 'http://www.w3.org/2000/svg';
/** The pointer: an arrowhead whose tip is at (0, 0), pointing down, 22 px wide and 15 px tall. */
const POINTER = 'M-11,-15 L11,-15 L0,0 Z';
/** Screen pixels between the ring's far edge and the pointer's tip. */
const POINTER_GAP = 10;

export class ZoneRings {
  private readonly svg: SVGSVGElement;
  private key = '';
  /** The kinds of the rings drawn now, in order, and their nodes: while a new list has the same kinds the nodes are moved, not replaced. */
  private kinds = '';
  private nodes: { poly: SVGPolygonElement; pointer: SVGGElement | null }[] = [];

  constructor(parent: HTMLElement) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'zone-ring-svg');
    this.svg.id = 'zone-rings';
    this.svg.style.display = 'none';
    parent.append(this.svg);
  }

  /** Draws these outlines (replacing the last ones); an empty list hides the layer. */
  show(rings: readonly ZoneRing[]): void {
    const key = rings.map((r) => `${r.kind}:${r.points.map((p) => `${p.x.toFixed(0)},${p.y.toFixed(0)}`).join(' ')}`).join('|');
    if (key === this.key) return;
    this.key = key;
    if (rings.length === 0) { this.svg.style.display = 'none'; this.svg.replaceChildren(); this.kinds = ''; this.nodes = []; return; }
    this.svg.style.display = 'block';
    const drawn = rings.filter((r) => r.points.length >= 3);
    const kinds = drawn.map((r) => r.kind).join(',');
    if (kinds !== this.kinds || this.nodes.length !== drawn.length) {
      this.kinds = kinds;
      this.nodes = drawn.map((r) => {
        const poly = document.createElementNS(NS, 'polygon');
        poly.setAttribute('class', `zone-ring ${r.kind}`);
        if (r.kind !== 'coach') return { poly, pointer: null };
        // the pointer's group is placed by a transform; the arrowhead inside it bobs (styles.css), so the two motions never fight
        const pointer = document.createElementNS(NS, 'g');
        pointer.setAttribute('class', 'zone-ring-pointer');
        const head = document.createElementNS(NS, 'path');
        head.setAttribute('class', 'zone-ring-pointer__head');
        head.setAttribute('d', POINTER);
        pointer.append(head);
        return { poly, pointer };
      });
      // the coach pointers go last, over every ring
      this.svg.replaceChildren(...this.nodes.map((n) => n.poly), ...this.nodes.flatMap((n) => (n.pointer === null ? [] : [n.pointer])));
    }
    drawn.forEach((r, i) => {
      const n = this.nodes[i];
      if (n === undefined) return;
      n.poly.setAttribute('points', r.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' '));
      if (n.pointer !== null) {
        // over the ring's far edge (its topmost point on the screen), above the thing it rings
        let top = r.points[0] as { x: number; y: number };
        for (const p of r.points) if (p.y < top.y) top = p;
        n.pointer.setAttribute('transform', `translate(${top.x.toFixed(1)} ${(top.y - POINTER_GAP).toFixed(1)})`);
      }
    });
  }

  get shown(): { kind: ZoneRingKind; points: number }[] {
    return [...this.svg.querySelectorAll('polygon')].map((p) => ({ kind: (p.getAttribute('class') ?? '').includes('preview') ? 'preview' : (p.getAttribute('class') ?? '').includes('coach') ? 'coach' : 'active', points: (p.getAttribute('points') ?? '').split(' ').length }));
  }
}
