// `demoTrap` (EA DemoTrapUpdate.cpp:103-275). Literal vectors: fixture:glaA fxg.TrapA (stock GLADemoTrap block: DefaultProximityMode, TriggerDetonationRange 40, IgnoreTargetTypes PROJECTILE
// UNATTACKABLE, AutoDetonationWithFriendsInvolved, DetonateWhenKilled; ScanRate 200 ms = 6 ticks) and fxg.TrapStrict (friends veto it, DetonationWeapon fxg.TrapBlast, scan every tick).
// The blast is the trap's death module (fxg.TrapBlast: 300 damage, radius 60). Enemies here cannot shoot (`noAttack`): a live tank would shoot the trap, and its death is not the subject.
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimEvent, SimObject } from '../../src';
import { setStatus } from '../../src/core/status';
import { demoTrapOf } from '../../src/demoTrap';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const gone = (o: SimObject): boolean => ((o.status[0] ?? 0) & 1) !== 0;
const trapKilled = (g: GlaAWorld, trap: SimObject): boolean => of(g.log, 'objectDied').some((e) => e.victim === trap.id);

function arena(template = 'fxg.TrapA') {
  const g = glaAWorld();
  const trap = g.spawn(template, 1, 400, 400);
  g.step(3);
  return { g, trap };
}
/** A tank that cannot shoot. */
function tank(g: GlaAWorld, x: number, y: number, owner = 2): SimObject {
  const t = g.spawn('fx.Tank', owner, x, y);
  setStatus(t.status, 'noAttack');
  return t;
}
const kinds = (extra: readonly string[]) => (r: RulesetInput): RulesetInput => ({
  ...r,
  objects: [...(r.objects ?? []), { ...(r.objects ?? []).find((o) => o.id === 'fx.Tank')!, id: 'fxg.OddTank', kinds: ['selectable', 'vehicle', 'canAttack', ...extra] }],
});
const press = (g: GlaAWorld, trap: SimObject, slot: 'primary' | 'secondary' | 'tertiary'): void => g.world.enqueue({ type: 'switchWeapon', player: 1, objects: [trap.id], slot });

describe('demoTrap: proximity mode (the default)', () => {
  it('detonates within TriggerDetonationRange 40 of an enemy vehicle: the trap dies and the blast hurts the enemy (300 of 400)', () => {
    const { g, trap } = arena();
    const t = tank(g, 430, 400);
    g.step(12);
    expect(trapKilled(g, trap)).toBe(true);
    expect(gone(trap)).toBe(true);
    expect(t.slots.body!.health).toBe(100);
    expect(demoTrapOf(trap)!.detonated).toBe(true);
  });

  it('a unit 41 away does not set it off; one at 39 does; at exactly 40 it does not (the partition\'s range test is strict, as EA\'s iterateObjectsInRange)', () => {
    for (const [x, expected] of [[441, false], [440, false], [439, true]] as const) {
      const { g, trap } = arena();
      tank(g, x, 400);
      g.step(60);
      expect(trapKilled(g, trap), `x=${x}`).toBe(expected);
    }
  });

  it('it scans every ScanRate (6 ticks): an enemy that arrives is found within 7 ticks', () => {
    const { g, trap } = arena();
    g.step(20);
    tank(g, 420, 400);
    const t = g.world.tick;
    g.step(8);
    const died = of(g.log, 'objectDied').find((e) => e.victim === trap.id)!;
    expect(died).toBeDefined();
    expect(died.tick - t).toBeLessThanOrEqual(7);
  });

  it('a friend alone does not set it off (AutoDetonationWithFriendsInvolved: friends are only skipped)', () => {
    const { g, trap } = arena();
    g.spawn('fxg.Rebel', 1, 410, 400);
    g.step(120);
    expect(trapKilled(g, trap)).toBe(false);
  });

  it('an enemy among friends does (and the friend is hit by the blast too)', () => {
    const { g, trap } = arena();
    const friend = g.spawn('fxg.Rebel', 1, 410, 400);
    tank(g, 425, 400);
    g.step(12);
    expect(trapKilled(g, trap)).toBe(true);
    expect(gone(friend)).toBe(true);
  });

  it('a neutral unit alone is skipped, not an enemy', () => {
    const { g, trap } = arena();
    tank(g, 410, 400, 3);
    tank(g, 395, 400, 0);
    g.step(120);
    expect(trapKilled(g, trap)).toBe(false);
  });

  it('IgnoreTargetTypes: an enemy of an ignored kind (unattackable) never sets it off, an ordinary one still does', () => {
    const g = glaAWorld({ ruleset: kinds(['unattackable']) });
    const trap = g.spawn('fxg.TrapA', 1, 400, 400);
    g.step(3);
    const odd = g.spawn('fxg.OddTank', 2, 410, 400);
    setStatus(odd.status, 'noAttack');
    g.step(120);
    expect(trapKilled(g, trap)).toBe(false);
    tank(g, 420, 400);
    g.step(12);
    expect(trapKilled(g, trap)).toBe(true);
  });

  it('anything above the terrain is skipped ("Don\'t detonate on anything airborne")', () => {
    const { g, trap } = arena();
    const hover = g.spawn('fxg.Trapped', 2, 410, 400); // an enemy object with no physics to bring it down
    hover.pos.z = 40;
    g.step(60);
    expect(trapKilled(g, trap)).toBe(false);
    hover.pos.z = 0;
    g.step(12);
    expect(trapKilled(g, trap)).toBe(true);
  });

  it('a dying enemy is skipped', () => {
    const { g, trap } = arena();
    const t = tank(g, 410, 400);
    setStatus(t.status, 'dying');
    g.step(60);
    expect(trapKilled(g, trap)).toBe(false);
  });

  it('a dozer that is defusing it (a disarm weapon and attacking) does not set it off; one that is not, does', () => {
    const g = glaAWorld({
      ruleset: (r) => ({
        ...r,
        objects: [...(r.objects ?? []), { ...(r.objects ?? []).find((o) => o.id === 'fx.Tank')!, id: 'fxg.DisarmDozer', kinds: ['selectable', 'vehicle', 'canAttack', 'dozer'], weaponSets: [{ key: '', conditions: [], weapons: [{ slot: 'primary', ref: 'fxg.DisarmGun' }] }] }],
        weapons: [...(r.weapons ?? []), { ...(r.weapons ?? []).find((w) => w.id === 'fx.RifleGun')!, id: 'fxg.DisarmGun', damage: { primary: 1, primaryRadius: 0, secondary: 0, secondaryRadius: 0, type: 'disarm', deathType: 'normal' } }],
      }),
    });
    const trap = g.spawn('fxg.TrapA', 1, 400, 400);
    const dozer = g.spawn('fxg.DisarmDozer', 2, 410, 400);
    setStatus(dozer.status, 'noAttack');
    setStatus(dozer.status, 'isAttacking');
    g.step(80);
    expect(trapKilled(g, trap)).toBe(false);
    setStatus(dozer.status, 'isAttacking', false);
    g.step(12);
    expect(trapKilled(g, trap)).toBe(true);
  });

  it('a trap still being built does nothing', () => {
    const g = glaAWorld();
    const site = g.world.create('fxg.TrapA', 1, { x: 400, y: 400, z: 0 }, 0, { underConstruction: true });
    tank(g, 410, 400);
    g.step(60);
    expect(gone(site)).toBe(false);
  });
});

describe('demoTrap: the three buttons (switchWeapon on the proximity / manual / detonation slot)', () => {
  it('the mode starts as proximity; the manual button makes it manual and the proximity button brings it back', () => {
    const { g, trap } = arena();
    expect(demoTrapOf(trap)!.mode()).toBe('proximity');
    press(g, trap, 'tertiary');
    g.step(2);
    expect(demoTrapOf(trap)!.mode()).toBe('manual');
    press(g, trap, 'secondary');
    g.step(2);
    expect(demoTrapOf(trap)!.mode()).toBe('proximity');
  });

  it('in manual mode an enemy standing on it does nothing; back in proximity mode it goes off at once', () => {
    const { g, trap } = arena();
    press(g, trap, 'tertiary');
    tank(g, 402, 400);
    g.step(150);
    expect(trapKilled(g, trap)).toBe(false);
    press(g, trap, 'secondary');
    g.step(10);
    expect(trapKilled(g, trap)).toBe(true);
  });

  it('the Detonate button blows it up in manual mode - with the bystander 39 away hit by the blast', () => {
    const { g, trap } = arena();
    press(g, trap, 'tertiary');
    g.step(2);
    const bystander = tank(g, 439, 400); // inside 40: a proximity trap would have gone off by itself
    g.step(30);
    expect(trapKilled(g, trap)).toBe(false);
    press(g, trap, 'primary');
    g.step(3);
    expect(trapKilled(g, trap)).toBe(true);
    expect(bystander.slots.body!.health).toBe(100);
    expect(demoTrapOf(trap)!.mode()).toBe('detonate');
  });

  it('the Detonate button works in proximity mode too', () => {
    const { g, trap } = arena();
    press(g, trap, 'primary');
    g.step(3);
    expect(trapKilled(g, trap)).toBe(true);
  });

  it('another player cannot press the buttons of your trap', () => {
    const { g, trap } = arena();
    g.world.enqueue({ type: 'switchWeapon', player: 2, objects: [trap.id], slot: 'primary' });
    g.step(5);
    expect(trapKilled(g, trap)).toBe(false);
    expect(of(g.log, 'commandRejected').some((e) => e.reason === 'notOwner')).toBe(true);
  });
});

describe('demoTrap: dying, the detonation weapon, the friends rule', () => {
  it('killed by an enemy (DetonateWhenKilled): it blows up all the same - the death module\'s blast hurts what stands near', () => {
    const { g, trap } = arena();
    const t = tank(g, 439, 400);
    g.world.damage(trap.id, { source: t.id, sourcePlayer: 2, damageType: 'armorPiercing', deathType: 'normal', amount: 1000, weapon: null });
    g.step(5);
    expect(trapKilled(g, trap)).toBe(true);
    expect(t.slots.body!.health).toBe(100);
  });

  it('a strict trap: a friend near it vetoes the blast even with an enemy next to it (no AutoDetonationWithFriendsInvolved)', () => {
    const { g, trap } = arena('fxg.TrapStrict');
    press(g, trap, 'secondary'); // proximity mode (the strict trap starts manual)
    g.spawn('fxg.Rebel', 1, 410, 400);
    tank(g, 420, 400);
    g.step(60);
    expect(trapKilled(g, trap)).toBe(false);
  });

  it('the strict trap with only an enemy near fires its DetonationWeapon at its own spot (300 damage) and dies, scanning every tick', () => {
    const { g, trap } = arena('fxg.TrapStrict');
    press(g, trap, 'secondary');
    g.step(2);
    const t = tank(g, 430, 400);
    g.step(3);
    expect(t.slots.body!.health).toBe(100);
    expect(trapKilled(g, trap)).toBe(true);
    expect(of(g.log, 'damaged').some((e) => e.victim === t.id && e.source === trap.id)).toBe(true);
  });

  it('the strict trap does not blow when killed (DetonateWhenKilled No): its weapon is never fired by the death', () => {
    const { g, trap } = arena('fxg.TrapStrict');
    const t = tank(g, 430, 400);
    press(g, trap, 'tertiary');
    g.step(3);
    g.world.damage(trap.id, { source: t.id, sourcePlayer: 2, damageType: 'armorPiercing', deathType: 'normal', amount: 1000, weapon: null });
    g.step(5);
    expect(t.slots.body!.health).toBe(400);
    expect(demoTrapOf(trap)!.detonated).toBe(false);
  });

  it('is hashed: the scan timer and the detonated flag; the same moves give the same hash', () => {
    const a = arena();
    const b = arena();
    expect(a.g.world.hash()).toBe(b.g.world.hash());
    a.g.step(4);
    b.g.step(4);
    expect(a.g.world.hash()).toBe(b.g.world.hash());
    press(a.g, a.trap, 'tertiary');
    a.g.step(1);
    b.g.step(1);
    expect(a.g.world.hash()).not.toBe(b.g.world.hash());
  });
});
