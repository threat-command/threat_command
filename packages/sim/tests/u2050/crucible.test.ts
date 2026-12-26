// 2050 Kiln generals, slice K8 (docs/plans/2050-generals-kiln-build.md): the Crucible, Ironclad's rank 2 card unit, on the committed 2050 rules. A heavy siege tank that drives like any tank, digs in
// (`ai.deployStyle`, the Pyre's mechanism) when it is on guard and idle or has a target in range, fires its 420 gun only while dug in, and while dug in turns its heat into armour
// (`deployedArmourAtCap` 0.3). Every expected number is written out here. It belongs to no general yet (K12), so the tests place it directly.
import { describe, expect, it } from 'vitest';
import { deployStateOf } from '../../src/ai/deployStyle';
import { heatOf } from '../../src/combat/heat';
import { hasStatus, setStatus } from '../../src/core/status';
import type { SimObject } from '../../src';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const READY_TO_MOVE = 0;
const READY_TO_ATTACK = 2;
const WEAPON = 'u2050.Weapon_SiegeGun';

type Obj = { id: string; buildable?: string; kinds: string[]; components: { type: string; config: Record<string, unknown> }[] };
const rules = (): Obj[] => loadU2050Files()['objects']!.entries as Obj[];
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;
const deployed = (o: SimObject): boolean => hasStatus(o.status, 'deployed');

/** Health a Crucible loses to one 10-point unresistable hit at `heat`, dug in (status `deployed`) or not. */
function lost(heat: number, dugIn: boolean): number {
  const g = u2050World(1);
  const c = g.make('u2050.Crucible', KILN, 500, 500);
  heatOf(c)!.setHeat(heat);
  if (dugIn) setStatus(c.status, 'deployed', true);
  const before = hp(c);
  c.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 10, weapon: null });
  return before - hp(c);
}

describe('the Crucible in the rules', () => {
  it('is a Kiln tank (the Ironclad card unit, K12), a heavy turret, a deploy-style AI, one heat config with dug-in armour 0.3, and a gun of range 420', () => {
    const c = rules().find((o) => o.id === 'u2050.Crucible')!;
    expect(c.buildable).toBe('yes');
    expect(c.kinds).toContain('vehicle');
    expect(c.components.filter((x) => x.type === 'ai.deployStyle')).toHaveLength(1);
    const heat = c.components.filter((x) => x.type === 'heat');
    expect(heat).toHaveLength(1);
    expect(heat[0]!.config['deployedArmourAtCap']).toBe(0.3);
    const gun = (loadU2050Files()['weapons']!.entries as { id: string; range: number; minRange: number; damage: { type: string; primary: number } }[]).find((w) => w.id === WEAPON)!;
    expect([gun.range, gun.minRange, gun.damage.type, gun.damage.primary]).toEqual([420, 80, 'armorPiercing', 90]);
  });

  it('a Kiln player cannot train it at an Assembly Plant (before K12 no general adds it), while a Ram trained beside it is built', () => {
    const g = u2050World(1);
    const plant = g.make('u2050.AssemblyPlant', KILN, 400, 400);
    g.make('u2050.FusionFurnace', KILN, 300, 300);
    g.world.enqueue({ type: 'train', player: KILN, objects: [plant.id], template: 'u2050.Crucible' });
    g.world.enqueue({ type: 'train', player: KILN, objects: [plant.id], template: 'u2050.Ram' });
    g.run(900);
    const rejected = g.events.filter((e) => e.type === 'commandRejected');
    expect(rejected).toHaveLength(1);
    const made = g.world.objects().map((o) => o.template.id);
    expect(made.filter((t) => t === 'u2050.Crucible')).toHaveLength(0);
    expect(made.filter((t) => t === 'u2050.Ram')).toHaveLength(1);
  });
});

describe('the Crucible in play', () => {
  it('drives: a move order takes it 200 away in 600 ticks and it does not dig in on the way', () => {
    const g = u2050World(1);
    const c = g.make('u2050.Crucible', KILN, 500, 500);
    g.world.enqueue({ type: 'move', player: KILN, objects: [c.id], to: { x: 700, y: 500 } });
    g.run(600);
    expect(c.pos.x).toBeGreaterThan(690);
    expect(deployed(c)).toBe(false);
    expect(deployStateOf(c)).toBe(READY_TO_MOVE);
  });

  it('digs in on guard: idle on a guard order it deploys (an idle guard flaps between dug in and packed, as the Pyre does: the guard order is re-issued when the dig-in ends), and a move order packs it', () => {
    const g = u2050World(1);
    const c = g.make('u2050.Crucible', KILN, 500, 500);
    g.world.enqueue({ type: 'guardPosition', player: KILN, objects: [c.id], at: { x: 500, y: 500 } });
    expect(g.until(() => deployed(c), 150)).toBe(true);
    expect(g.world.tick).toBeGreaterThanOrEqual(75); // the spades take 2.5 s (75 ticks)
    expect(deployStateOf(c)).toBe(READY_TO_ATTACK);
    g.world.enqueue({ type: 'move', player: KILN, objects: [c.id], to: { x: 700, y: 500 } });
    g.run(5);
    expect(deployed(c)).toBe(false);
  });

  it('fires its long gun only while dug in: a Workshop 400 away is shelled, every shot with the status deployed and none before 60 ticks', () => {
    const g = u2050World(1);
    const c = g.make('u2050.Crucible', KILN, 300, 500);
    const near = g.make('u2050.Workshop', ARGENT, 700, 500);
    g.world.enqueue({ type: 'attackObject', player: KILN, objects: [c.id], target: near.id });
    const shots: { tick: number; dugIn: boolean }[] = [];
    for (let i = 0; i < 400; i++) {
      for (const e of g.run(1)) if (e.type === 'weaponFired' && e.source === c.id && e.weapon === WEAPON) shots.push({ tick: g.world.tick, dugIn: deployed(c) });
    }
    expect(shots.length).toBeGreaterThanOrEqual(2);
    expect(shots.every((s) => s.dugIn)).toBe(true);
    expect(shots[0]!.tick).toBeGreaterThanOrEqual(60);
    expect(hp(near)).toBeLessThan(near.slots.body!.maxHealth);
    expect(c.pos.x).toBeCloseTo(300, 0); // in range already, so it never had to drive
  });

  it('takes less damage hot and dug in: 10 points cost 10 cold or undeployed, 8.5 dug in at half heat, 7 dug in at the cap', () => {
    expect(lost(100, false)).toBe(10);
    expect(lost(0, true)).toBe(10);
    expect(lost(50, true)).toBe(8.5);
    expect(lost(100, true)).toBe(7);
  });
});
