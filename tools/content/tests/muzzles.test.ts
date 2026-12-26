// Where a shot leaves each armed 2050 model (2050 look pass 2026-10-23: "a lot of the units' lasers, bullets, etc. look like they come from under the unit") and where the supply crate pile
// stands on the dock ("crates should be on the platform and not beside it"). Reads the COMMITTED unit-bindings.json, the ruleset and the art index: no shipped release needed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from '../build-rules';
import { pointInsideBounds } from '@threat-command/client/fx/muzzle';
import type { PilePlace, ShotPoints } from '@threat-command/client/fx/muzzle';

const PACK = join(REPO, 'content/packs/u2050-rules');
const read = <T>(rel: string): T => JSON.parse(readFileSync(join(REPO, rel), 'utf8')) as T;

interface Binding { art: string; scale: number; muzzle?: ShotPoints; pile?: PilePlace }
const bindings = read<{ bindings: Record<string, Binding>; noModel: string[]; unbound: string[] }>('content/packs/u2050-rules/unit-bindings.json');
const objects = read<{ entries: { id: string; weaponSets?: { weapons?: unknown[] }[] }[] }>('content/packs/u2050-rules/rules/objects.json').entries;
const artIndex = read<{ extents: Record<string, [number, number, number]> }>('tools/content/art-index.json');
// Every armed Null Directive piece has its model (the faction batch), so each has a muzzle to place
const NO_ART_YET: string[] = ['u2050.Auger', 'u2050.Mandate', 'u2050.Phalanx', 'u2050.Spindle']; // the four armed later entries draw the engine's stand-in until WP9b of docs/plans/null-directive-completion.md; their muzzle points come with their models
const armed = objects.filter((o) => (o.weaponSets ?? []).some((w) => (w.weapons?.length ?? 0) > 0)).map((o) => o.id).filter((id) => !NO_ART_YET.includes(id));

describe('muzzle data of the armed 2050 units', () => {
  it('there are armed objects, and nearly all have art (the harness is not empty)', () => {
    expect(armed.length).toBeGreaterThan(50); // 53 armed objects after the Zero Hour strip (FI-1)
    expect(armed.filter((id) => bindings.bindings[id] !== undefined).length).toBeGreaterThan(armed.length - 5);
  });

  it('every armed object with art has a muzzle origin defined', () => {
    const missing = armed.filter((id) => bindings.bindings[id] !== undefined && (bindings.bindings[id]!.muzzle === undefined || bindings.bindings[id]!.muzzle!.points.length === 0));
    expect(missing).toEqual([]);
  });

  it('an armed object without art is one of the few that draw nothing (no model to take a muzzle from)', () => {
    const none = armed.filter((id) => bindings.bindings[id] === undefined);
    for (const id of none) expect(bindings.noModel.includes(id) || bindings.unbound.includes(id)).toBe(true);
  });

  it('every muzzle origin is inside its model\'s bounds and above the ground, not under the hull', () => {
    let checked = 0;
    const bad: string[] = [];
    for (const id of armed) {
      const m = bindings.bindings[id]?.muzzle;
      if (m === undefined) continue;
      const height = m.bounds.max[1] - Math.max(0, m.bounds.min[1]);
      for (const p of m.points) {
        checked++;
        if (!pointInsideBounds(p.at, m.bounds)) bad.push(`${id}: ${JSON.stringify(p.at)} outside ${JSON.stringify(m.bounds)}`);
        // above the ground, and not in the lowest tenth of the model (a shot from under the hull); a bomber (the Cinder is one) drops from its belly and a mine has no height to speak of
        else if (p.at[1] < Math.max(0.02, height * 0.1) && !/Bomber|Cinder|Comet|Tripwire|Drone|Tick/.test(id)) bad.push(`${id}: origin ${p.at[1]} is under the hull (height ${height.toFixed(2)})`);
      }
    }
    expect(checked).toBeGreaterThan(50);
    expect(bad).toEqual([]);
  });

  it('a turret\'s or barrel\'s point is carried by that node, so it follows the gun; only turretless art is carried by its root', () => {
    for (const id of armed) {
      const m = bindings.bindings[id]?.muzzle;
      if (m === undefined) continue;
      for (const p of m.points) {
        if (p.source === 'barrel' || p.source === 'turret') expect(['BARREL', 'TURRET'].some((n) => p.follow.toUpperCase() === n) || /TURRET|BARREL|GUN/i.test(p.follow)).toBe(true);
        if (p.source === 'weapon') expect(p.follow).toMatch(/Hand|Clavicle|Forearm|Upperarm/i);
        expect(p.local.every((v) => Number.isFinite(v))).toBe(true);
        expect(p.at.every((v) => Number.isFinite(v))).toBe(true);
      }
    }
  });

  it('known cases: the Pyre fires from the end of its 13 m barrel, the Hail from its rails, the Bison from its nose not a rotor tip', () => {
    const at = (id: string, i = 0): readonly [number, number, number] => bindings.bindings[`u2050.${id}`]!.muzzle!.points[i]!.at;
    expect(at('Pyre')[0]).toBeGreaterThan(6);
    expect(at('Hail')[1]).toBeGreaterThan(3.5);
    expect(at('Bison')[0]).toBeLessThan(11.2);
  });
});

describe('the supply crate pile stands on the dock\'s platform', () => {
  const dock = bindings.bindings['u2050.SupplyDock']!;
  const size = artIndex.extents['u2050.SupplyDock']!; // [length x, height y, width z] in model units

  it('the dock has pile data', () => {
    expect(dock.pile).toBeDefined();
  });

  it('the pile\'s centre lies inside the platform\'s footprint (it was drawn past the far edge, beside it) with room for its 3 x 2 crates', () => {
    const p = dock.pile!.at;
    // a crate is about a tenth of the dock's width; the pile is 3 crates along x and 2 across
    const crate = (Math.min(size[0], size[2]) * 0.09) / 1; // model units: the unit layer sizes crates as 9 percent of the shorter side
    expect(Math.abs(p[0]) + crate * 1.5).toBeLessThanOrEqual(size[0] / 2);
    expect(Math.abs(p[2]) + crate).toBeLessThanOrEqual(size[2] / 2);
  });

  it('it stands on the deck slab, not on the ground and not in the air', () => {
    const y = dock.pile!.at[1];
    expect(y).toBeGreaterThan(0.2);
    expect(y).toBeLessThan(1.0);
  });

  it('the pile\'s carrying node is a node of the model (its root), so it moves with the dock', () => {
    expect(dock.pile!.follow).toBe('SUPPLY-DOCK');
  });
});
