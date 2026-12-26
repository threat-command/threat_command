// The queued paths of the selected units (the 2050 game, K5): a unit's Shift-queued orders as a line from the unit through each point, with a marker at each point; a
// patrol as its loop; and the patrol being armed as a dashed preview. A screen-space SVG over the scene, like the Guard Area rings (ui/zoneRings.ts): the app projects the
// ground points and hands over the screen points. No game logic here.
export type QueuePathKind = 'queue' | 'patrol' | 'preview';
/** `points` is the line (a unit's own position first, then its queued points); `marks` are the points that get a marker. */
export interface QueuePath { kind: QueuePathKind; points: readonly { x: number; y: number }[]; marks: readonly { x: number; y: number }[]; closed: boolean }

const NS = 'http://www.w3.org/2000/svg';

export class QueuePaths {
  private readonly svg: SVGSVGElement;
  private key = '';

  constructor(parent: HTMLElement) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('class', 'queue-path-svg');
    this.svg.id = 'queue-paths';
    this.svg.style.display = 'none';
    parent.append(this.svg);
  }

  /** Draws these paths (replacing the last ones); an empty list hides the layer. */
  show(paths: readonly QueuePath[]): void {
    const key = paths.map((p) => `${p.kind}:${p.closed}:${p.points.map((q) => `${q.x.toFixed(0)},${q.y.toFixed(0)}`).join(' ')}/${p.marks.length}`).join('|');
    if (key === this.key) return;
    this.key = key;
    if (paths.length === 0) { this.svg.style.display = 'none'; this.svg.replaceChildren(); return; }
    this.svg.style.display = 'block';
    const nodes: SVGElement[] = [];
    for (const p of paths) {
      if (p.points.length === 0) continue;
      const line = document.createElementNS(NS, p.closed ? 'polygon' : 'polyline');
      line.setAttribute('class', `queue-path ${p.kind}`);
      line.setAttribute('points', p.points.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(' '));
      nodes.push(line);
      for (const q of p.marks) {
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('class', `queue-marker ${p.kind}`);
        dot.setAttribute('cx', q.x.toFixed(1));
        dot.setAttribute('cy', q.y.toFixed(1));
        dot.setAttribute('r', '4');
        nodes.push(dot);
      }
    }
    this.svg.replaceChildren(...nodes);
  }

  get shown(): { kind: QueuePathKind; points: number }[] {
    return [...this.svg.querySelectorAll('.queue-path')].map((p) => ({ kind: (p.getAttribute('class') ?? '').split(' ')[1] as QueuePathKind, points: (p.getAttribute('points') ?? '').split(' ').length }));
  }
}
