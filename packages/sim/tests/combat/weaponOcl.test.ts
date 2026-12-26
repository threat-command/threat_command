// Weapon creation lists (docs/plans/2050-projectiles.md decision 3.2): a weapon's `fireOcl` runs at the firer when it fires, its `projectileDetonationOcl` at the
// projectile when it detonates, for every pack's weapons: the same weapons under a `zh.` id create their lists too (the gate that kept Zero Hour inert is gone).
import { describe, expect, it } from 'vitest';
import type { SimObject, Vec3 } from '../../src';
import { weaponsOf } from '../../src/combat';
import { SHELL, SPHERE_1, combatData, dummy, makeCombatWorld, shooter, spec, unit, weaponDef } from '../fixtures/combat';

interface Call { ocl: string; source: number | null; pos: Vec3; owner: number }

/** Replaces the creation list service with a recorder: the hook under test is what calls it. */
function recordOcl(world: { services: { ocl: { run: (ocl: string, ctx: { source: SimObject | null; pos: Vec3; owner: number }) => number[] } } }): Call[] {
  const calls: Call[] = [];
  world.services.ocl.run = (ocl, ctx) => {
    calls.push({ ocl, source: ctx.source === null ? null : ctx.source.id, pos: { ...ctx.pos }, owner: ctx.owner });
    return [];
  };
  return calls;
}

const native = { fireOcl: 'x.FireList', projectileDetonationOcl: 'x.DetonateList' };

describe('weapon creation lists', () => {
  it('u2050 instant weapon: the fire list is created at the firer, once per shot', () => {
    const gun = weaponDef({ id: 'u2050.Weapon_Gun', primaryDamage: 10, range: 150, native });
    const w = makeCombatWorld({ templates: [shooter('u2050.Weapon_Gun'), dummy()], data: combatData([gun]) });
    const calls = recordOcl(w.world);
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 160, 100);
    expect(weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id })).toBe(true);
    expect(calls).toEqual([{ ocl: 'x.FireList', source: s.id, pos: { x: 100, y: 100, z: 0 }, owner: 1 }]); // at the firer, not the target; no detonation list without a projectile
  });

  it('u2050 shell: the fire list at the firer on launch, the detonation list at the shell where it lands', () => {
    const gun = weaponDef({ id: 'u2050.Weapon_Shell', primaryDamage: 60, primaryRadius: 5, range: 250, projectile: 'fx.Shell', projectileSpeed: 400 / 30, delayMinTicks: 60, delayMaxTicks: 60, native });
    const w = makeCombatWorld({ templates: [shooter('u2050.Weapon_Shell'), dummy(), SHELL], data: combatData([gun]) });
    const calls = recordOcl(w.world);
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 280, 100);
    weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
    expect(calls.map((c) => c.ocl)).toEqual(['x.FireList']);
    for (let i = 0; i < 30; i++) w.world.step();
    expect(calls.map((c) => c.ocl)).toEqual(['x.FireList', 'x.DetonateList']);
    const d = calls[1] as Call;
    expect(d.source).not.toBe(s.id); // the list is placed by the projectile
    expect(d.pos.x).toBeCloseTo(280, 6);
    expect(d.pos.y).toBeCloseTo(100, 6);
    expect(d.owner).toBe(1);
  });

  it('u2050 missile: the detonation list runs where the missile explodes', () => {
    const rocket = weaponDef({ id: 'u2050.Weapon_Rocket', primaryDamage: 40, primaryRadius: 10, range: 600, projectile: 'fx.Missile', delayMinTicks: 1000, delayMaxTicks: 1000, native });
    const missile = { ...SHELL, id: 'fx.Missile', geometry: SPHERE_1, kinds: ['projectile', 'smallMissile'], components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), spec('ai.missile', { initialVelocityPerSec: 150, maxSpeedPerSec: 300, ignitionDelayMs: 600, distanceToTargetForLock: 75 })] };
    const w = makeCombatWorld({ templates: [shooter('u2050.Weapon_Rocket'), unit({ id: 'fx.Walker', hp: 1e9, armor: null, weapon: null, driver: false, geometry: SPHERE_1 }), missile], data: combatData([rocket]) });
    const calls = recordOcl(w.world);
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Walker', 2, 400, 100);
    t.pos.z = 5;
    weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
    for (let i = 0; i < 60; i++) w.world.step();
    expect(calls.map((c) => c.ocl)).toEqual(['x.FireList', 'x.DetonateList']);
    expect((calls[1] as Call).pos.x).toBeCloseTo(400, 6);
  });

  it('a weapon with no list creates nothing, even under u2050', () => {
    const gun = weaponDef({ id: 'u2050.Weapon_Plain', primaryDamage: 10, range: 150 });
    const w = makeCombatWorld({ templates: [shooter('u2050.Weapon_Plain'), dummy()], data: combatData([gun]) });
    const calls = recordOcl(w.world);
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const t = w.spawn('fx.Dummy', 2, 160, 100);
    weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id });
    expect(calls).toEqual([]);
  });

  it('Zero Hour weapons run their lists too: a zh. shell and a zh. gun create the fire list, and the shell its detonation list where it lands', () => {
    const shell = weaponDef({ id: 'zh.ToxinShells', primaryDamage: 60, primaryRadius: 5, range: 250, projectile: 'fx.Shell', projectileSpeed: 400 / 30, delayMinTicks: 60, delayMaxTicks: 60, native });
    const gun = weaponDef({ id: 'zh.Gun', primaryDamage: 10, range: 150, native });
    const w = makeCombatWorld({ templates: [shooter('zh.ToxinShells'), shooter('zh.Gun', 'fx.GunShooter'), dummy(), SHELL], data: combatData([shell, gun]) });
    const calls = recordOcl(w.world);
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const g = w.spawn('fx.GunShooter', 1, 100, 300);
    const t = w.spawn('fx.Dummy', 2, 280, 100);
    const t2 = w.spawn('fx.Dummy', 2, 160, 300);
    expect(weaponsOf(s)!.fire('primary', { kind: 'object', id: t.id })).toBe(true);
    expect(weaponsOf(g)!.fire('primary', { kind: 'object', id: t2.id })).toBe(true);
    for (let i = 0; i < 30; i++) w.world.step();
    expect(calls.map((c) => c.ocl).sort()).toEqual(['x.DetonateList', 'x.FireList', 'x.FireList']);
    expect(calls.filter((c) => c.ocl === 'x.FireList').map((c) => c.source).sort()).toEqual([s.id, g.id].sort());
    const det = calls.find((c) => c.ocl === 'x.DetonateList') as Call;
    expect(det.pos.x).toBeCloseTo(280, 6);
    expect(det.pos.y).toBeCloseTo(100, 6);
  });
});
