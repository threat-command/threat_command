// Argent's Mesh on the ground (docs/components/mesh.md; what to draw is packages/client/src/ui/meshModel.ts `meshOverlayPlan`): a faint cyan wash over the ground the person's joined
// nodes cover, one outline round all of it, the anchors' reach as a dotted ring while a node is handled, a grey dashed circle for a selected node that is not joined, and the circle a
// node being placed would add. A screen-space SVG over the scene like the Guard Area rings (ui/zoneRings.ts): the app projects the world shapes and hands over screen points.
export interface ScreenPt { x: number; y: number }

/** One frame of the overlay in screen points; null hides it. */
export interface MeshOverlayView {
  strength: 'faint' | 'full';
  /** The joined nodes' circles (the wash: one fill under all of them, so overlaps do not darken). */
  cover: ScreenPt[][];
  /** The outline round the union, as open runs. */
  edge: ScreenPt[][];
  reach: ScreenPt[][];
  loose: ScreenPt[][];
  preview: { points: ScreenPt[]; joins: boolean } | null;
}

const NS = 'http://www.w3.org/2000/svg';
const pts = (p: readonly ScreenPt[]): string => p.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' ');

function shape(tag: 'polygon' | 'polyline', cls: string, points: readonly ScreenPt[]): SVGElement {
  const e = document.createElementNS(NS, tag);
  e.setAttribute('class', cls);
  e.setAttribute('points', pts(points));
  return e;
}

function group(cls: string, kids: SVGElement[]): SVGGElement {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('class', cls);
  g.append(...kids);
  return g;
}

export class MeshOverlay {
  private readonly svg: SVGSVGElement;
  private key = '';

  constructor(parent: HTMLElement) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'mesh-svg');
    this.svg.id = 'mesh-overlay';
    this.svg.style.display = 'none';
    parent.append(this.svg);
  }

  show(v: MeshOverlayView | null): void {
    const key = v === null ? '' : `${v.strength}|${[v.cover, v.edge, v.reach, v.loose].map((list) => list.map(pts).join('/')).join('|')}|${v.preview === null ? '' : `${v.preview.joins}:${pts(v.preview.points)}`}`;
    if (key === this.key) return;
    this.key = key;
    if (v === null) { this.svg.style.display = 'none'; this.svg.replaceChildren(); return; }
    this.svg.style.display = 'block';
    this.svg.dataset.strength = v.strength;
    const closed = (list: ScreenPt[][]): ScreenPt[][] => list.filter((p) => p.length >= 3);
    const open = v.edge.filter((p) => p.length >= 2);
    const kids: SVGElement[] = [
      group('mesh-cover', closed(v.cover).map((p) => shape('polygon', 'mesh-cover__disc', p))),
      group('mesh-reach', closed(v.reach).map((p) => shape('polygon', 'mesh-reach__ring', p))),
      // the outline twice: a dark halo under the line, so it reads on sand, snow and grass alike
      group('mesh-edge', [...open.map((p) => shape('polyline', 'mesh-edge__halo', p)), ...open.map((p) => shape('polyline', 'mesh-edge__line', p))]),
      group('mesh-loose', closed(v.loose).map((p) => shape('polygon', 'mesh-loose__ring', p))),
    ];
    if (v.preview !== null && v.preview.points.length >= 3) kids.push(shape('polygon', `mesh-preview${v.preview.joins ? '' : ' mesh-preview--out'}`, v.preview.points));
    this.svg.replaceChildren(...kids);
  }

  /** What is drawn now, for tests and QA: the count of each part and the strength. */
  get shown(): { strength: string | null; cover: number; edge: number; reach: number; loose: number; preview: 'joins' | 'out' | null } {
    const n = (cls: string): number => this.svg.querySelectorAll(`.${cls}`).length;
    const p = this.svg.querySelector('.mesh-preview');
    return {
      strength: this.svg.style.display === 'none' ? null : (this.svg.dataset.strength ?? null),
      cover: n('mesh-cover__disc'), edge: n('mesh-edge__line'), reach: n('mesh-reach__ring'), loose: n('mesh-loose__ring'),
      preview: p === null ? null : (p.getAttribute('class') ?? '').includes('--out') ? 'out' : 'joins',
    };
  }

  dispose(): void { this.svg.remove(); }
}
