// Placed objects of the generator (supplies, tech, props): drawn once for an orbit representative and copied by the symmetry group. The uids are sequential, in placement order.

import type { MapOwnerV0, MapSrcObjectV0, PtV0 } from '@threat-command/packs';
import { snapFor } from './symmetry';
import type { SymGroup } from './symmetry';

export const roundObjectAngle = (angle: number): number => Math.round(angle * 1000) / 1000;

export class ObjectSink {
  readonly list: MapSrcObjectV0[] = [];
  private readonly snap: (p: PtV0) => PtV0;
  constructor(readonly g: SymGroup) { this.snap = snapFor(g); }

  private uid(): string { return `o${String(this.list.length + 1).padStart(4, '0')}`; }

  /** The positions `addOrbit` would place for a position (nothing is added). */
  orbitPositions(pos: Readonly<PtV0>): PtV0[] {
    const placed: PtV0[] = [];
    for (let k = 0; k < this.g.order; k++) {
      const q = this.snap(this.g.apply(k, pos));
      const p: PtV0 = [Math.round(q[0]), Math.round(q[1])];
      if (!placed.some((o) => Math.abs(o[0] - p[0]) < 1 && Math.abs(o[1] - p[1]) < 1)) placed.push(p);
    }
    return placed;
  }

  /** One object at a position as given (no orbit): for placements that choose their own set of positions. */
  addAt(template: string, pos: Readonly<PtV0>, owner: MapOwnerV0, angle = 0): void {
    this.list.push({ uid: this.uid(), template, pos: [pos[0], pos[1]], z: 0, angle: roundObjectAngle(angle), owner, name: null });
  }

  /** The orbit of one object: a copy for every distinct image of the position, heading turned with the element. Returns the positions placed. */
  addOrbit(template: string, pos: Readonly<PtV0>, owner: MapOwnerV0, angle = 0): PtV0[] {
    const placed: PtV0[] = [];
    for (let k = 0; k < this.g.order; k++) {
      const q = this.snap(this.g.apply(k, pos));
      const p: PtV0 = [Math.round(q[0]), Math.round(q[1])];
      if (placed.some((o) => Math.abs(o[0] - p[0]) < 1 && Math.abs(o[1] - p[1]) < 1)) continue;
      placed.push(p);
      const a = this.g.heading(k, angle);
      this.list.push({ uid: this.uid(), template, pos: p, z: 0, angle: Math.round(a * 1000) / 1000, owner, name: null });
    }
    return placed;
  }
}
