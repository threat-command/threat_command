// The Scud Storm (EA SUPERWEAPON_ScudStorm: `AttackNugget NumberOfShots = 9`, reload 300,000 ms with a public timer) and the shot limit behind it (EA `aiAttackPosition(pos, maxShotsToFire)`,
// `Weapon::setMaxShotCount`). Literal vectors: fixture:glaA fxg.ScudSite and fxg.ScudGun (80 damage, radius 30, a shot every 300 ms = 9 ticks, range 9000), reload 9000 ticks.
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimEvent, SimObject } from '../../src';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const shots = (g: GlaAWorld, site: SimObject) => of(g.log, 'weaponFired').filter((e) => e.source === site.id && e.weapon === 'fxg.ScudGun');

function storm(ruleset?: (r: RulesetInput) => RulesetInput) {
  const g = glaAWorld(ruleset === undefined ? {} : { ruleset });
  const site = g.spawn('fxg.ScudSite', 1, 200, 200);
  const target = g.spawn('fxg.Trapped', 2, 900, 900); // an enemy building at the target
  return { g, site, target };
}
const fireAt = (g: GlaAWorld, site: SimObject, x: number, y: number): void => g.world.enqueue({ type: 'specialPower', player: 1, objects: [site.id], power: 'fxg.PowerScud', pos: { x, y } });

describe('Scud Storm: the timer', () => {
  it('is ready 9,000 ticks (300,000 ms) after the structure is complete - not a tick before - and says so once', () => {
    const { g, site } = storm();
    g.step(8998);
    fireAt(g, site, 900, 900);
    g.step(1); // tick 8999
    expect(of(g.log, 'commandRejected').filter((e) => e.reason === 'notReady')).toHaveLength(1);
    expect(of(g.log, 'specialPowerReady')).toHaveLength(0);
    g.step(1); // tick 9000
    expect(of(g.log, 'specialPowerReady')).toEqual([expect.objectContaining({ tick: 9000, power: 'fxg.PowerScud', player: 1 })]);
    fireAt(g, site, 900, 900);
    g.step(2);
    expect(of(g.log, 'specialPowerFired')).toHaveLength(1);
  });

  it('is ready again 9,000 ticks after it is fired', () => {
    const { g, site } = storm();
    g.step(9000);
    fireAt(g, site, 900, 900);
    g.step(1);
    const fired = of(g.log, 'specialPowerFired')[0]!.tick;
    g.step(8990);
    fireAt(g, site, 900, 900);
    g.step(1);
    expect(of(g.log, 'specialPowerFired')).toHaveLength(1); // 8991 ticks after: still reloading
    const readyAgain = of(g.log, 'specialPowerReady').filter((e) => e.tick > fired);
    g.step(20);
    expect(of(g.log, 'specialPowerReady').filter((e) => e.tick > fired)).toHaveLength(readyAgain.length + 1);
    const second = of(g.log, 'specialPowerReady').filter((e) => e.tick > fired)[0]!;
    expect(second.tick - fired).toBe(9000);
  });

  it('the countdown is public: the enemy sees it (a public timer of a structure)', () => {
    const { g, site } = storm();
    g.step(10);
    const timers = g.world.powers.publicTimers();
    expect(timers.some((t) => t.player === 1 && t.power === 'fxg.PowerScud' && t.source === site.id)).toBe(true);
    expect(timers.find((t) => t.power === 'fxg.PowerScud')!.readyTick).toBe(9000);
  });
});

describe('Scud Storm: nine missiles', () => {
  it('fires exactly nine shots at the target, nine ticks apart, and then stops (mutation 9: one shot)', () => {
    const { g, site } = storm();
    g.step(9000);
    fireAt(g, site, 900, 900);
    g.step(200);
    const s = shots(g, site);
    expect(s).toHaveLength(9);
    for (let i = 1; i < s.length; i++) expect(s[i]!.tick - s[i - 1]!.tick).toBe(9);
    g.step(300);
    expect(shots(g, site)).toHaveLength(9); // the order is over
  });

  it('the missiles land at the power\'s target (the second coordinate), not at the edge of the map the list was placed at', () => {
    const { g, site, target } = storm();
    g.step(9000);
    fireAt(g, site, 900, 900);
    g.step(200);
    expect(target.slots.body!.health).toBe(0); // 9 x 80 = 720 against 300
    expect(shots(g, site).every((e) => e.target.kind === 'position' && Math.round(e.target.pos.x) === 900 && Math.round(e.target.pos.y) === 900)).toBe(true);
  });

  it('afterwards the site is idle with its weapon lock released: a second firing 9000 ticks later makes nine more', () => {
    const { g, site } = storm();
    g.step(9000);
    fireAt(g, site, 900, 900);
    g.step(200);
    expect(site.slots.ai!.isIdle()).toBe(true);
    expect((site.slots.weapons as unknown as { lockState(): unknown }).lockState()).toBeNull();
    g.step(9000);
    fireAt(g, site, 900, 900);
    g.step(200);
    expect(shots(g, site)).toHaveLength(18);
  });

  it('NumberOfShots is data: a list that says 3 fires 3, one that says 1 fires 1', () => {
    for (const n of [1, 3]) {
      const { g, site } = storm((r) => ({ ...r, objectCreationLists: r.objectCreationLists?.map((o) => o.id !== 'fxg.OclScud' ? o : { ...o, steps: [{ kind: 'attack', numberOfShots: n, weaponSlot: 'primary', deliveryDecalRadius: 0 }] }) }));
      g.step(9000);
      fireAt(g, site, 900, 900);
      g.step(200);
      expect(shots(g, site), `n=${n}`).toHaveLength(n);
    }
  });

  it('the enemy is told: the power fires as the usual `specialPowerFired` with the target position', () => {
    const { g, site } = storm();
    g.step(9000);
    fireAt(g, site, 900, 900);
    g.step(2);
    expect(of(g.log, 'specialPowerFired')[0]).toMatchObject({ player: 1, power: 'fxg.PowerScud', source: site.id, pos: { x: 900, y: 900 } });
  });
});

describe('AiSlot.attackPosition with a shot limit (EA aiAttackPosition maxShotsToFire)', () => {
  it('stops after that many shots of the unit, counted from the order', () => {
    const g = glaAWorld();
    const shooter = g.spawn('fxg.Hunter', 1, 200, 200);
    g.step(1);
    shooter.slots.ai!.attackPosition({ x: 300, y: 200 }, 3);
    g.step(200);
    const fired = of(g.log, 'weaponFired').filter((e) => e.source === shooter.id);
    expect(fired).toHaveLength(3);
    expect(shooter.slots.ai!.isIdle()).toBe(true);
  });

  it('without a limit it goes on (until told otherwise)', () => {
    const g = glaAWorld();
    const shooter = g.spawn('fxg.Hunter', 1, 200, 200);
    g.step(1);
    shooter.slots.ai!.attackPosition({ x: 300, y: 200 });
    g.step(200);
    expect(of(g.log, 'weaponFired').filter((e) => e.source === shooter.id).length).toBeGreaterThan(3);
    expect(shooter.slots.ai!.goal().kind).toBe('attackPosition');
  });

  it('the limit counts shots from the order, not from creation: a second order of 2 shots fires 2 more', () => {
    const g = glaAWorld();
    const shooter = g.spawn('fxg.Hunter', 1, 200, 200);
    g.step(1);
    shooter.slots.ai!.attackPosition({ x: 300, y: 200 }, 2);
    g.step(150);
    shooter.slots.ai!.attackPosition({ x: 300, y: 200 }, 2);
    g.step(150);
    expect(of(g.log, 'weaponFired').filter((e) => e.source === shooter.id)).toHaveLength(4);
  });

  it('the limit is part of the hash only while it is in force', () => {
    const a = glaAWorld();
    const b = glaAWorld();
    const sa = a.spawn('fxg.Hunter', 1, 200, 200);
    b.spawn('fxg.Hunter', 1, 200, 200);
    a.step(1);
    b.step(1);
    sa.slots.ai!.attackPosition({ x: 300, y: 200 }, 100);
    b.world.objects().find((o) => o.template.id === 'fxg.Hunter')!.slots.ai!.attackPosition({ x: 300, y: 200 });
    a.step(2);
    b.step(2);
    expect(a.world.hash()).not.toBe(b.world.hash());
  });
});
