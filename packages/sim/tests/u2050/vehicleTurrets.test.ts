// solar.io's report "units walk away under fire", rules half: the 2050 tanks carry a `main` turret slot, so a standing Sabre with an enemy beside or behind it aims with its turret and keeps its hull
// where it is. On the committed rules (content/packs/u2050-rules) and the real engine parts; the numbers are written out, never derived from the rules.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;

type Any = Record<string, any>;

/** The rules as they were before the vehicles had turrets: the Sabre's AI component without its turret list. */
function withoutSabreTurret(files: RulesFiles): void {
  const sabre = (files['objects']!.entries as Any[]).find((o) => o['id'] === 'u2050.Sabre')!;
  for (const c of sabre['components'] as Any[]) if (String(c['type']).startsWith('ai.')) c['config'].turrets = [];
}

interface Aim { fired: boolean; hullYaw: number; turretYaw: number }

/** A Sabre at (500, 500) facing +x, standing still, told to fire on an unarmed Kiln Hark `dx, dy` away from it (inside its 180 range); the hull and turret yaw (radians, 0 = +x) at the Sabre's first shot. */
function firstShot(dx: number, dy: number, edit?: (files: RulesFiles) => void): Aim {
  const w = u2050World(1, edit);
  const sabre = w.make('u2050.Sabre', ARGENT, 500, 500);
  expect(sabre.yaw).toBe(0);
  const hark = w.make('u2050.Hark', KILN, 500 + dx, 500 + dy);
  w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [sabre.id], target: hark.id });
  const fired = w.until(() => w.events.some((e) => e.type === 'weaponFired' && e.source === sabre.id), 240);
  const t = (sabre as SimObject).slots.turrets as { yaw: readonly [number, number] } | undefined;
  return { fired, hullYaw: sabre.yaw, turretYaw: t?.yaw[0] ?? 0 };
}

describe('a standing Sabre with an enemy in range beside or behind it', () => {
  it('beside it (90 degrees, 120 units): fires with the turret turned and the hull still', () => {
    const a = firstShot(0, 120);
    expect(a.fired).toBe(true);
    expect(a.hullYaw).toBeCloseTo(0, 6);
    expect(a.turretYaw).toBeGreaterThan(Math.PI / 2 - 0.05);
    expect(a.turretYaw).toBeLessThan(Math.PI / 2 + 0.05);
  });

  it('behind it (180 degrees, 120 units): fires with the turret turned round and the hull still', () => {
    const a = firstShot(-120, 0);
    expect(a.fired).toBe(true);
    expect(a.hullYaw).toBeCloseTo(0, 6);
    expect(Math.abs(a.turretYaw)).toBeGreaterThan(Math.PI - 0.05);
  });

  it('on the old rules (no turret slot) the hull is what turns, and the turret yaw never moves', () => {
    const a = firstShot(0, 120, withoutSabreTurret);
    expect(a.fired).toBe(true);
    expect(a.hullYaw).toBeGreaterThan(Math.PI / 2 - 0.05);
    expect(a.hullYaw).toBeLessThan(Math.PI / 2 + 0.05);
    expect(a.turretYaw).toBe(0);
  });
});
