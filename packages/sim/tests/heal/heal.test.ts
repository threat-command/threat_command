// autoHeal (AutoHealBehavior.cpp) and baseRegenerate (BaseRenerateUpdate.cpp); plan 3.8 and 6.11; docs/components/auto-heal.md,
// base-regenerate.md. The timelines are in tests/vectors/heal.json, typed by hand.
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimObject } from '../../src';
import { baseRegenAmount, createRng, setStatus } from '../../src';
import vectors from '../vectors/heal.json';
import { baseCRuleset, makeCWorld } from '../fixtures/baseC';
import type { CWorld } from '../fixtures/baseC';

const hurt = (o: SimObject, amount: number): void =>
  o.slots.body!.attemptDamage({ source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount, weapon: null });
const hp = (o: SimObject): number => o.slots.body!.health;

describe('baseRegenerate', () => {
  it('the amount of one heal: 3 * maxHealth * rate / 30 in float32 (GEN-C-H1)', () => {
    for (const v of vectors.baseRegenAmount) expect(baseRegenAmount(v.maxHealth, v.ratePerSecond), `${v.maxHealth} at ${v.ratePerSecond}`).toBeCloseTo(v.amount, 6);
  });

  it('nothing for 90 ticks after the last damage, then 0.3 every 3 ticks (GEN-C-H2)', () => {
    const t = vectors.baseRegenTimeline;
    const w = makeCWorld();
    const b = w.make(t.building, 1);
    w.run(5);
    hurt(b, t.damage);
    expect(hp(b)).toBe(t.healthJustBeforeFirstHeal);
    w.run(t.delayTicks - 1);
    expect(hp(b)).toBe(t.healthJustBeforeFirstHeal); // 89 ticks later: still nothing
    w.run(1);
    expect(hp(b)).toBeCloseTo(t.healthJustBeforeFirstHeal + 0.3, 5);
    let ran = 0;
    for (const row of t.healsAfterDelayPlus) {
      w.run(row.ticks - ran);
      ran = row.ticks;
      expect(hp(b), `+${row.ticks}`).toBeCloseTo(row.health, 4);
    }
  });

  it('a second hit puts the delay back to 90 ticks (GEN-C-H3)', () => {
    const w = makeCWorld();
    const b = w.make('fx.C.Regen', 1);
    w.run(5);
    hurt(b, 100);
    w.run(60);
    hurt(b, 100);
    expect(hp(b)).toBe(800);
    w.run(89);
    expect(hp(b)).toBe(800);
    w.run(1);
    expect(hp(b)).toBeCloseTo(800.3, 5);
  });

  it('it stops at full health and sleeps; the next damage wakes it (GEN-C-H4)', () => {
    const w = makeCWorld();
    const b = w.make('fx.C.Regen', 1);
    w.run(5);
    hurt(b, 1);
    w.run(90 + 12);
    expect(hp(b)).toBe(1000); // 1 point is 3 heals of 0.3 plus a little: done in 4 heals
    expect(b.nextCallTick[b.components.findIndex((c) => c.type === 'baseRegenerate')]).toBe(Number.POSITIVE_INFINITY);
    hurt(b, 1);
    w.run(89);
    expect(hp(b)).toBe(999);
    w.run(1);
    expect(hp(b)).toBeGreaterThan(999);
  });

  it('not while under construction, and never once it is being sold (GEN-C-H5)', () => {
    const w = makeCWorld();
    const building = w.world.create('fx.C.Regen', 1, { x: 400, y: 400, z: 0 }, 0, { underConstruction: true });
    w.run(2);
    hurt(building, 100);
    w.run(200);
    expect(hp(building)).toBe(900); // under construction: sleeps one tick at a time and heals nothing
    w.world.completeConstruction(building, null);
    w.run(10);
    expect(hp(building)).toBeGreaterThan(900); // complete: heals
    const sold = w.make('fx.C.Regen', 1, 600, 400);
    w.run(2);
    hurt(sold, 100);
    setStatus(sold.status, 'sold');
    w.run(300);
    expect(hp(sold)).toBe(900);
  });

  it('it still heals while underpowered but not while otherwise disabled (GEN-C-H6)', () => {
    const w = makeCWorld();
    const a = w.make('fx.C.Regen', 1, 400, 400);
    const b = w.make('fx.C.Regen', 1, 700, 400);
    w.run(5);
    hurt(a, 100);
    hurt(b, 100);
    w.world.setDisabled(a, 'underpowered', true);
    w.world.setDisabled(b, 'emp', true);
    w.run(150);
    expect(hp(a)).toBeGreaterThan(900);
    expect(hp(b)).toBe(900);
  });

  it('with a base regeneration rate of 0 it never runs', () => {
    const rs: RulesetInput = baseCRuleset();
    (rs.gameData as Record<string, unknown>).baseRegenHealthPercentPerSecond = 0;
    const w = makeCWorld({ ruleset: rs });
    const b = w.make('fx.C.Regen', 1);
    w.run(5);
    hurt(b, 100);
    w.run(300);
    expect(hp(b)).toBe(900);
  });
});

describe('autoHeal, healing itself', () => {
  it('the timeline: nothing for StartHealingDelay (150 ticks) after the last damage, then 10 every 30 ticks until full (GEN-C-H7)', () => {
    const t = vectors.selfHealTimeline;
    const w = makeCWorld();
    const o = w.make(t.template, 1);
    w.run(40); // past the random first phase
    hurt(o, t.damage);
    let ran = 0;
    for (const row of t.healthAt) {
      w.run(row.afterDamage - ran);
      ran = row.afterDamage;
      expect(hp(o), `+${row.afterDamage}`).toBe(row.health);
    }
  });

  it('a new hit re-arms the start delay (GEN-C-H8)', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.SelfHealer', 1);
    w.run(40);
    hurt(o, 100);
    w.run(149);
    hurt(o, 50); // one tick before the first pulse
    w.run(149);
    expect(hp(o)).toBe(350);
    w.run(1);
    expect(hp(o)).toBe(360);
  });

  it('an upgrade-triggered healer does nothing until the upgrade, then starts on the next tick; removing the upgrade stops it (GEN-C-H9)', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.UpgradeHealer', 1);
    w.run(40);
    hurt(o, 100);
    w.run(400);
    expect(hp(o)).toBe(400);
    w.world.giveObjectUpgrade(o, 'fx.C.UpHeal');
    w.run(1);
    expect(hp(o)).toBe(410); // woken by the upgrade: a hurt object heals on the first update
    w.run(30);
    expect(hp(o)).toBe(420);
    w.world.removeObjectUpgrade(o, 'fx.C.UpHeal');
    w.run(300);
    expect(hp(o)).toBe(420);
  });

  it('without a start delay a hit wakes the healer at once, but never earlier than the next pulse is due (GEN-C-H10)', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.QuickHealer', 1); // 5 every 9 ticks (300 ms), no start delay
    w.run(40);
    hurt(o, 100);
    w.run(1);
    expect(hp(o)).toBe(405); // a hit woke it for the next tick
    w.run(3);
    hurt(o, 10);
    w.run(5); // 8 ticks after the pulse at +1, which came again at +10
    expect(hp(o)).toBe(395); // still waiting: the hit did not wake it early
    w.run(1);
    expect(hp(o)).toBe(400);
  });
});

describe('veterancy upgrades (Object::onVeterancyLevelChanged)', () => {
  it('a promotion gives the level\'s object upgrade, and the elite upgrade switches the stock auto-heal on (GEN-C-H15)', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.EliteHealer', 1);
    o.slots.experience!.setLevel('veteran');
    expect([...o.upgrades]).toEqual(['fx.Upgrade_Veterancy_VETERAN']);
    hurt(o, 100);
    const veteran = hp(o);
    w.run(100);
    expect(hp(o)).toBe(veteran); // a veteran does not heal
    o.slots.experience!.setLevel('elite'); // the promotion rescales max health and keeps the ratio
    expect(o.upgrades.has('fx.Upgrade_Veterancy_ELITE')).toBe(true);
    const elite = hp(o);
    w.run(1);
    expect(hp(o)).toBeCloseTo(elite + 10, 9); // elite: the module is on and a hurt object pulses at the next update
    w.run(9);
    expect(hp(o)).toBeCloseTo(elite + 20, 9); // every 9 ticks (300 ms)
  });

  it('a regular level gives no upgrade and a world without such upgrades gives none (GEN-C-H16)', () => {
    const w = makeCWorld();
    const o = w.make('fx.C.Rider', 1);
    o.slots.experience!.setLevel('veteran');
    o.slots.experience!.setLevel('regular');
    expect([...o.upgrades]).toEqual(['fx.Upgrade_Veterancy_VETERAN']); // never taken away, as in the original
  });
});

describe('autoHeal, healing others', () => {
  it('a radius healer heals allies in range, itself included, and no one else (GEN-C-H11)', () => {
    const w = makeCWorld();
    const aura = w.make('fx.C.Aura', 1, 400, 400);
    const near = w.make('fx.C.Rider', 1, 450, 400);
    const far = w.make('fx.C.Rider', 1, 600, 400);
    const foe = w.make('fx.C.Truck', 2, 420, 420);
    for (const o of [aura, near, far, foe]) hurt(o, 20);
    w.run(40);
    expect([hp(aura) > 280, hp(near) > 80, hp(far), hp(foe)]).toEqual([true, true, 80, 280]);
  });

  it('two radius healers do not stack: an object takes the healing of one of them per period (GEN-C-H12)', () => {
    const solo = makeCWorld();
    const duo = makeCWorld();
    solo.make('fx.C.Aura', 1, 400, 400);
    duo.make('fx.C.Aura', 1, 400, 400);
    duo.make('fx.C.Aura', 1, 410, 400);
    const a = solo.make('fx.C.Rider', 1, 450, 400);
    const b = duo.make('fx.C.Rider', 1, 450, 400);
    hurt(a, 90);
    hurt(b, 90);
    solo.run(100);
    duo.run(100);
    // each period (10 ticks) the target accepts 6 from the healer that holds it and refuses the other
    expect(hp(b)).toBe(hp(a));
    expect(hp(a)).toBeGreaterThan(10);
  });

  it('AffectsWholePlayer with a kind list heals every matching unit of the player anywhere, and skips itself (GEN-C-H13)', () => {
    const w = makeCWorld({ seed: 4 });
    const banner = w.make('fx.C.Banner', 1, 100, 100);
    const a = w.make('fx.C.Rider', 1, 700, 700);
    const b = w.make('fx.C.Rider', 1, 900, 200);
    const tank = w.make('fx.C.Truck', 1, 500, 500); // not infantry
    const foe = w.make('fx.C.Rider', 2, 520, 520);
    for (const o of [banner, a, b, tank, foe]) hurt(o, 20);
    const r = createRng(0);
    r.setState(w.world.rng.getState());
    const phase = r.int(1, 10); // the first update (tick 1) draws the random phase of the 9 tick period
    w.run(40);
    const gained = [a, b].map((o) => hp(o) - 80);
    expect(gained[0]).toBeGreaterThanOrEqual(8); // at least two pulses of 4
    expect(gained[0] % 4).toBe(0);
    expect(gained[1]).toBe(gained[0]);
    expect([hp(banner), hp(tank), hp(foe)]).toEqual([280, 280, 80]);
    // pulses at ticks 1 + phase, 10 + phase, ... (300 ms is 9 ticks)
    const pulses = Math.floor((40 - 1 - phase) / 9) + 1;
    expect(gained[0]).toBe(4 * pulses);
  });

  it('SingleBurst heals once and goes to sleep (GEN-C-H14)', () => {
    const w = makeCWorld();
    w.make('fx.C.Pulse', 1, 400, 400);
    const o = w.make('fx.C.Rider', 1, 440, 400);
    hurt(o, 90);
    w.run(40);
    expect(hp(o)).toBe(60); // 10 + 50
    hurt(o, 30);
    w.run(100);
    expect(hp(o)).toBe(30);
  });
});

describe('who heals through the engine type', () => {
  it('object healing goes through the body, so the armour\'s healing coefficient applies', () => {
    const rs: RulesetInput = baseCRuleset();
    const armor = (rs.armors ?? []).find((a) => a.id === 'fx.BaseArmor') as { damagePercent: Record<string, number> };
    armor.damagePercent.healing = 50;
    const w: CWorld = makeCWorld({ ruleset: rs });
    const o = w.make('fx.C.SelfHealer', 1);
    w.run(40);
    hurt(o, 100);
    w.run(150);
    expect(hp(o)).toBe(405); // 10 at 50 percent
  });
});
