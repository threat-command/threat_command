// Turrets (EA TurretAI.cpp:392, 968, 1226). Spec: docs/components/turret.md. Mutation 1 (Math.sin in turret.ts) is
// caught by tests/core/purity.test.ts; the behavioural tests here pin the numbers that depend on atan2.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, SimObject, Target } from '../../src';
import { attackStep, turretsOf } from '../../src/combat';
import { combatData, dummy, makeCombatWorld, unit, weaponDef } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

const RATE = Math.PI / 30; // 180 degrees per second, per tick
const TURRET_ROTATE = 47;
const has = (o: SimObject, bit: number): boolean => ((o.conditions[bit >>> 5] ?? 0) & (1 << (bit & 31))) !== 0;
const gun = weaponDef({ id: 'fx.TG', primaryDamage: 10, range: 500, delayMinTicks: 5, delayMaxTicks: 5 });

type TurretIn = Record<string, unknown>; // authored in ruleset units; the fixture converts them as the compiler does

function setup(turret: TurretIn = {}, extra: TurretIn[] = [], yaw = 0): { w: CombatWorld; t: SimObject; foe: (x: number, y: number, z?: number) => Target; fireStep: (x: number, y: number) => string } {
  const cfg: TurretIn = { slot: 'main', turnRateDegPerSec: 180, controlledSlots: ['primary'], ...turret };
  const w = makeCombatWorld({
    templates: [unit({ id: 'fx.Turreted', hp: 1e6, weapon: 'fx.TG', driver: false, turrets: { turrets: [cfg, ...extra] } }), dummy('fx.Foe')],
    data: combatData([gun]),
  });
  const t = w.spawn('fx.Turreted', 1, 100, 100, yaw);
  const f = w.spawn('fx.Foe', 2, 100, 100);
  const foe = (x: number, y: number, z = 0): Target => { f.pos.x = x; f.pos.y = y; f.pos.z = z; return { kind: 'object', id: f.id }; };
  const fireStep = (x: number, y: number): string => attackStep(t, foe(x, y), f.pos).result;
  return { w, t, foe, fireStep };
}

describe('turning', () => {
  it('turns one rate (pi/30) per call toward a target 90 degrees to the left', () => {
    const { t, foe } = setup();
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    const target = foe(100, 200);
    expect(ts.aim(target)).toBe(false);
    expect(ts.yaw[0]).toBeCloseTo(RATE, 12);
    ts.aim(target);
    expect(ts.yaw[0]).toBeCloseTo(2 * RATE, 12);
  });

  it('becomes aligned on exactly the 15th call (15 x 6 degrees = 90), and stays exactly there', () => {
    const { t, foe } = setup();
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    const target = foe(100, 200);
    const results: boolean[] = [];
    for (let i = 0; i < 17; i++) results.push(ts.aim(target));
    expect(results.indexOf(true)).toBe(14);
    expect(ts.yaw[0]).toBeCloseTo(Math.PI / 2, 9);
    expect(results.slice(14)).toEqual([true, true, true]);
  });

  it('takes the short way round: body yaw 170 degrees, target at -170 degrees, the turret turns +6 degrees, not -6', () => {
    const deg = Math.PI / 180;
    const { t, foe } = setup({}, [], 170 * deg);
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    const target = foe(100 + 1000 * Math.cos(-170 * deg), 100 + 1000 * Math.sin(-170 * deg)); // relative bearing +20 degrees
    ts.aim(target);
    expect(ts.yaw[0]).toBeCloseTo(RATE, 9);
    for (let i = 0; i < 3; i++) ts.aim(target);
    expect(ts.aim(target)).toBe(true); // 5 x 6 = 30 > 20: snapped on, aligned
    expect(ts.yaw[0]).toBeCloseTo(20 * deg, 9);
  });

  it('the turret angle is relative to the body: a body already facing the target needs no turn', () => {
    const { t, foe } = setup({}, [], Math.PI / 2);
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    expect(ts.aim(foe(100, 300))).toBe(true);
    expect(ts.yaw[0]).toBeCloseTo(0, 9);
  });

  it('aligned means within about 2 degrees (0.035 rad): a slow turret 0.03 rad off counts as aligned at once', () => {
    const { t, foe } = setup({ turnRateDegPerSec: 1 });
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    // bearing 0.03 rad: target at (100 + 1000, 100 + 1000 * tan(0.03))
    expect(ts.aim(foe(1100, 100 + 1000 * Math.tan(0.03)))).toBe(true);
    // 0.06 rad off is not
    const { t: t2, foe: foe2 } = setup({ turnRateDegPerSec: 1 });
    expect((turretsOf(t2) as NonNullable<ReturnType<typeof turretsOf>>).aim(foe2(1100, 100 + 1000 * Math.tan(0.06)))).toBe(false);
  });

  it('turretRotate is set while the turret turns and cleared when it snaps onto the target', () => {
    const { t, foe } = setup();
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    const target = foe(100, 200);
    ts.aim(target);
    expect(has(t, TURRET_ROTATE)).toBe(true);
    for (let i = 0; i < 14; i++) ts.aim(target);
    expect(has(t, TURRET_ROTATE)).toBe(true); // the 15th step is a full step, not a snap
    ts.aim(target); // already there: the remaining difference is under one step, so it snaps
    expect(has(t, TURRET_ROTATE)).toBe(false);
  });

  it('aim() with no turrets configured on the slot reports aligned, and a vanished target is not aligned', () => {
    const { t, foe } = setup();
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    expect(ts.aimFor('secondary', foe(100, 200))).toBe(true); // no turret controls the secondary slot
    expect(ts.controls('primary')).toBe(true);
    expect(ts.controls('secondary')).toBe(false);
    expect(ts.aim({ kind: 'object', id: 9999 })).toBe(false);
  });
});

describe('recentring', () => {
  it('holds its angle for 60 ticks after the last aim, then returns at half speed', () => {
    const { w, t, foe } = setup();
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    const target = foe(100, 200);
    for (let i = 0; i < 16; i++) ts.aim(target);
    const yaw0 = ts.yaw[0];
    expect(yaw0).toBeCloseTo(Math.PI / 2, 9);
    w.run(59);
    expect(ts.yaw[0]).toBeCloseTo(yaw0, 12);
    w.run(1); // tick 60: 60 ticks since the last aim
    expect(ts.yaw[0]).toBeCloseTo(yaw0 - RATE / 2, 9);
    w.run(200);
    expect(ts.yaw[0]).toBeCloseTo(0, 12);
    expect(has(t, TURRET_ROTATE)).toBe(false);
  });

  it('a natural angle of 90 degrees is the rest position and the start position', () => {
    const { t } = setup({ naturalYawDeg: 90 });
    expect((turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>).yaw[0]).toBeCloseTo(Math.PI / 2, 12);
  });

  it('two identical turreted worlds hash the same after 20 idle ticks', () => {
    const a = setup();
    const b = setup();
    a.w.run(20);
    b.w.run(20);
    expect(a.w.world.hash()).toBe(b.w.world.hash());
  });
});

describe('firing needs an aligned turret (attackStep)', () => {
  it('notAligned for 14 calls while the turret swings 90 degrees, then fired', () => {
    const { fireStep } = setup();
    const results: string[] = [];
    for (let i = 0; i < 16; i++) results.push(fireStep(100, 200));
    expect(results.slice(0, 14).every((r) => r === 'notAligned')).toBe(true);
    expect(results[14]).toBe('fired');
    expect(results[15]).toBe('notReady');
  });

  it('a target out of range is reported before alignment so the AI moves instead of waiting', () => {
    const { fireStep } = setup();
    expect(fireStep(100, 2000)).toBe('outOfRange');
  });
});

describe('two turrets and pitch', () => {
  it('each turret aims only for the weapon slot it controls', () => {
    const { t, foe } = setup({}, [{ slot: 'alt', turnRateDegPerSec: 180, controlledSlots: ['secondary'] }]);
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    ts.aimFor('primary', foe(100, 200));
    expect(ts.yaw[0]).toBeGreaterThan(0);
    expect(ts.yaw[1]).toBe(0);
    ts.aimFor('secondary', foe(100, 200));
    expect(ts.yaw[1]).toBeGreaterThan(0);
    expect(ts.count).toBe(2);
  });

  it('a pitching turret raises toward a target above it at the pitch rate (90 deg/s = pi/60 per tick) and snaps onto asin(95/len)', () => {
    const { t, foe } = setup({ allowsPitch: true, pitchRateDegPerSec: 90 });
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    const target = foe(200, 100, 100); // 100 ahead, base 100 up: 95 above the firer's centre line (height 10 / 2)
    const wanted = Math.asin(95 / Math.sqrt(100 * 100 + 95 * 95));
    ts.aim(target);
    expect(ts.pitch[0]).toBeCloseTo(Math.PI / 60, 12);
    for (let i = 0; i < 20; i++) ts.aim(target);
    expect(ts.pitch[0]).toBeCloseTo(wanted, 9);
  });

  it('the minimum pitch stops the barrel from pointing below it', () => {
    const { t, foe } = setup({ allowsPitch: true, pitchRateDegPerSec: 90, minPhysicalPitchDeg: 0 });
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    for (let i = 0; i < 5; i++) ts.aim(foe(200, 100, -100));
    expect(ts.pitch[0]).toBe(0);
  });

  it('a fixed fire pitch overrides the target pitch', () => {
    const { t, foe } = setup({ allowsPitch: true, pitchRateDegPerSec: 600, firePitchDeg: 45 });
    const ts = turretsOf(t) as NonNullable<ReturnType<typeof turretsOf>>;
    for (let i = 0; i < 10; i++) ts.aim(foe(200, 100, 500));
    expect(ts.pitch[0]).toBeCloseTo(Math.PI / 4, 9);
  });

  it('a body without a turret is aligned only when its locomotion has turned it to the bearing', () => {
    const faced: number[] = [];
    const loco: ComponentFactory = {
      type: 'test.loco', phase: 'normal', status: 'ported',
      create(obj): Component {
        obj.slots.locomotion = { setGoal() {}, clearGoal() {}, state: () => 'idle', path: () => [], faceTowards: (yaw: number) => void faced.push(yaw) };
        return { type: 'test.loco', key: 'loco', writeHash: () => {} };
      },
    };
    const w = makeCombatWorld({
      templates: [unit({ id: 'fx.Body', hp: 1e6, weapon: 'fx.TG', driver: false, extra: [{ type: 'test.loco', key: 'loco', config: {} }] }), dummy('fx.Foe')],
      data: combatData([gun]), extraFactories: [loco],
    });
    const m = w.spawn('fx.Body', 1, 100, 100, 0);
    const f = w.spawn('fx.Foe', 2, 100, 200);
    expect(attackStep(m, { kind: 'object', id: f.id }, f.pos).result).toBe('notAligned');
    expect(faced).toHaveLength(1);
    expect(faced[0]).toBeCloseTo(Math.PI / 2, 12);
    m.yaw = Math.PI / 2;
    expect(attackStep(m, { kind: 'object', id: f.id }, f.pos).result).toBe('fired');
  });
});
