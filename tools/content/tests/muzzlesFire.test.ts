// Twin-barrel guns have a muzzle point per barrel, and soldiers fire in the aim pose of their firing clip (2050 reports 2026-10-24: "there are two barrels so it should be coming from both
// barrels"; "they partially bend in half and then a bullet comes out of their foot"). Reads the COMMITTED unit-bindings.json and the ruleset: no shipped release needed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from '../build-rules';
import type { ShotPoints } from '@threat-command/client/fx/muzzle';

const read = <T>(rel: string): T => JSON.parse(readFileSync(join(REPO, rel), 'utf8')) as T;
interface Binding { art: string; muzzle?: ShotPoints }
const bindings = read<{ bindings: Record<string, Binding> }>('content/packs/u2050-rules/unit-bindings.json').bindings;
const objects = read<{ entries: { id: string; weaponSets?: { weapons?: unknown[] }[] }[] }>('content/packs/u2050-rules/rules/objects.json').entries;
const armed = objects.filter((o) => (o.weaponSets ?? []).some((w) => (w.weapons?.length ?? 0) > 0)).map((o) => o.id);

describe('a twin-barrel gun has a muzzle point per barrel, so its shots can alternate', () => {
  const twins = ['Anvil', 'Lumen', 'Magpie'];

  it('the three twin-barrel units have exactly two points, and the Sabre, a single-barrel tank, one', () => {
    for (const t of twins) expect(bindings[`u2050.${t}`]!.muzzle!.points.length, t).toBe(2);
    expect(bindings['u2050.Sabre']!.muzzle!.points.length).toBe(1);
  });

  it('the two points are apart (two barrels, not one barrel twice), and both ahead of the hull\'s middle, carried by the barrel node so both follow the gun\'s yaw and pitch', () => {
    for (const t of twins) {
      const [a, b] = bindings[`u2050.${t}`]!.muzzle!.points;
      expect(Math.abs(a!.at[2] - b!.at[2]), t).toBeGreaterThan(0.5);
      expect(Math.hypot(a!.at[0] - b!.at[0], a!.at[1] - b!.at[1], a!.at[2] - b!.at[2]), t).toBeGreaterThan(0.5);
      expect(a!.at[0], t).toBeGreaterThan(1);
      expect(b!.at[0], t).toBeGreaterThan(1);
      expect(a!.follow).toBe(b!.follow);
    }
  });

  it('no model has two points in the same place', () => {
    let pairs = 0;
    for (const id of armed) {
      const pts = bindings[id]?.muzzle?.points ?? [];
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) { pairs++; expect(Math.hypot(pts[i]!.at[0] - pts[j]!.at[0], pts[i]!.at[1] - pts[j]!.at[1], pts[i]!.at[2] - pts[j]!.at[2]), id).toBeGreaterThan(0.05); }
    }
    expect(pairs).toBeGreaterThanOrEqual(3);
  });
});

describe('a soldier fires in the aim pose of his firing clip', () => {
  const soldiers = armed.filter((id) => (bindings[id]?.muzzle?.points ?? []).some((p) => p.source === 'weapon'));

  it('there are soldiers (the harness is not empty)', () => {
    expect(soldiers.length).toBeGreaterThan(10);
  });

  it('every soldier names the part of his firing clip to hold, after the fold to the knee is over and long enough to loop', () => {
    for (const id of soldiers) {
      const fire = bindings[id]!.muzzle!.fire;
      expect(fire, id).toBeDefined();
      expect(fire!.clip, id).toBe('shoot');
      // the shipped clip folds from standing to kneeling in its first 2.5 s: the bend that was drawn at every shot. The Stoker's own clip is 3 s and stands from its first frame to its last (he hoses from the hip), so nothing is skipped but its start
      expect(fire!.from, id).toBeGreaterThanOrEqual(id === 'u2050.Stoker' ? 0.5 : 3);
      expect(fire!.to - fire!.from, id).toBeGreaterThanOrEqual(1);
      expect(fire!.to, id).toBeLessThanOrEqual(9.1);
    }
  });

  it('a vehicle has no fire window', () => {
    expect(bindings['u2050.Sabre']!.muzzle!.fire).toBeUndefined();
  });
});
