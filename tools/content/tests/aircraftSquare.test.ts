// The Comet, Shade and Shrike meshes came out of the generator turned 10 to 15 degrees from their own length axis, so they flew crabbed and parked tail-heavy with a wing over the deck edge.
// The binding turns and shifts them square (art-scale.json `turnDeg`, `offset`). The outlines below are measured off the shipped meshes (convex hull, model frame x forward, z right,
// world units at the binding scale); the assertions run them through the committed bindings.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './helpers';

type P = [number, number];
const MESH: Record<string, P[]> = {
  'u2050.Comet': [[-18.5, -4.7], [-10.2, -19.5], [-5.6, -18.7], [20.0, 8.3], [-16.1, 19.5], [-20.0, 18.3], [-19.6, 3.0]],
  'u2050.Shade': [[-9.0, -3.0], [-4.3, -11.0], [-1.1, -11.1], [9.5, 3.9], [-5.0, 11.4], [-6.5, 11.1], [-7.6, 9.7], [-9.5, 1.6]],
  'u2050.Shrike': [[-18.4, -0.2], [-18.1, -2.0], [-8.5, -20.0], [-4.5, -19.3], [3.8, -13.0], [18.4, 5.7], [-2.4, 17.0], [-11.9, 20.0], [-15.7, 19.3], [-15.9, 19.2]],
};
const bindings = (JSON.parse(readFileSync(join(REPO, 'content/packs/u2050-rules/unit-bindings.json'), 'utf8')) as { bindings: Record<string, { scale: number; turnDeg?: number; offset?: [number, number, number] }> }).bindings;

/** Distance from `p` to the outline `poly`. */
function toOutline(p: P, poly: readonly P[]): number {
  return Math.min(...poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
  }));
}

describe('aircraft art is drawn square to its heading', () => {
  for (const [id, mesh] of Object.entries(MESH)) {
    it(`${id}: the drawn outline is the same on both sides of the heading and centred on the aircraft`, () => {
      const b = bindings[id]!;
      const t = ((b.turnDeg ?? 0) * Math.PI) / 180;
      const [ox, , oz] = b.offset ?? [0, 0, 0];
      const drawn = mesh.map(([hx, hz]): P => {
        const x = hx + ox * b.scale;
        const z = hz + oz * b.scale;
        return [x * Math.cos(t) + z * Math.sin(t), -x * Math.sin(t) + z * Math.cos(t)];
      });
      const xs = drawn.map((p) => p[0]);
      const zs = drawn.map((p) => p[1]);
      // the worst mirrored vertex, against the generator's own unevenness (under 2.5 units); turned as made it is 6 to 11 off
      expect(Math.max(...drawn.map(([x, z]) => toOutline([x, -z], drawn)))).toBeLessThan(2.5);
      expect(Math.abs(Math.max(...xs) + Math.min(...xs)) / 2, 'nose to tail').toBeLessThan(1);
      expect(Math.abs(Math.max(...zs) + Math.min(...zs)) / 2, 'wing tip to wing tip').toBeLessThan(1);
    });
  }
});
