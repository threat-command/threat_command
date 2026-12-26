// 2050 Null Directive N4: Foreclosure (docs/plans/2050-generals-null-build.md slice N4, open question 3 defaults). Lean Draw's Core component is turned into the capstone (effect `foreclosure`,
// 30 s, 2 percent) so the launch goes through the real `specialPower` command. For 30 s, once a second, every finished enemy structure that is unpowered (switched off by its owner's brown-out,
// or its owner's power is cut by a Blackout or a power hack, which both go through `Economy.sabotagePower`) loses 2 percent of its maximum health, ignoring armour, and can die of it.
import { describe, expect, it } from 'vitest';
import { makeDamageInfo } from '../../src/combat/damage';
import { hasStatus } from '../../src/core/status';
import type { SimObject } from '../../src';
import { FOE, ND, ndWorld } from '../fixtures/u2050Nd';
import type { NdWorld } from '../fixtures/u2050Nd';
import type { RulesFiles } from '../fixtures/u2050';

type Entry = { id: string; components?: { type: string; config: Record<string, unknown> }[] };

const edit = (files: RulesFiles): void => {
  for (const sp of files['specialPowers']!.entries as { id: string; reloadMs: number }[]) if (sp.id === 'u2050.Power_LeanDraw') sp.reloadMs = 1000; // the real cooldown is 5 minutes
  const card = (files['objects']!.entries as Entry[]).find((o) => o.id === 'u2050.Core')!.components!.find((c) => c.type === 'power.nullCard')!; // the first nullCard on the Core is Lean Draw
  Object.assign(card.config, { effect: 'foreclosure', seconds: 30, percentPerSecond: 2 });
};

/** The Null Directive with a Core; Argent with a Rotary Turret (powered) and a Command Bunker (not), 100 power short unless `supply`. */
function scene(power: 'deficit' | 'supply' | 'blackout') {
  const w = ndWorld(1, edit);
  const core = w.make('u2050.Core', ND, 100, 100);
  const turret = w.make('u2050.RotaryTurret', FOE, 2000, 2000);
  const bunker = w.make('u2050.CommandBunker', FOE, 2400, 2000);
  const eco = w.world.services.economy;
  if (power === 'deficit') eco.upkeep(FOE, 100, true);
  else if (power === 'supply') { eco.upkeep(FOE, 100, true); eco.upkeep(FOE, -1000, true); }
  else eco.sabotagePower(FOE, w.world.tick + 2000);
  w.run(2);
  return { w, core, turret, bunker };
}
const press = (w: NdWorld, core: SimObject): void => {
  w.world.enqueue({ type: 'purchaseScience', player: ND, science: 'u2050.Science_Card_Standard_R2_LeanDraw' });
  w.run(2);
  w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw' });
  w.run(1);
};
const hp = (o: SimObject): number => o.slots.body!.health;
const me = (w: NdWorld) => w.world.players[ND]!;

describe('Foreclosure', () => {
  it('the launch sets the record for 30 s (900 ticks)', () => {
    const { w, core } = scene('deficit');
    expect(me(w).foreclosureUntil).toBeUndefined();
    press(w, core);
    expect(me(w).foreclosureUntil! - w.world.tick).toBe(900);
  });

  it('a powered enemy structure switched off by a deficit loses 2 percent of its health a second, 30 times, and nothing after; the others of its owner lose none', () => {
    const { w, core, turret, bunker } = scene('deficit');
    expect((turret.disabled[0] ?? 0) !== 0, 'the deficit switched the turret off').toBe(true);
    expect((bunker.disabled[0] ?? 0) !== 0, 'the bunker is not a powered building').toBe(false);
    const max = turret.slots.body!.maxHealth;
    const bunkerFull = hp(bunker);
    press(w, core);
    const launch = w.world.tick;
    const hits: number[] = [];
    let last = hp(turret);
    if (last < max) hits.push(launch); // the first hit lands on the launch tick itself
    while (w.world.tick < launch + 1200) {
      w.run(1);
      if (hp(turret) < last) hits.push(w.world.tick);
      last = hp(turret);
    }
    expect(hits.length, '30 seconds, once a second').toBe(30);
    expect(hits.map((t) => t - launch)).toEqual(Array.from({ length: 30 }, (_, i) => i * 30));
    expect(hp(turret)).toBeCloseTo(max * 0.4, 3); // 30 hits of 2 percent of its maximum, 60 percent in all, and nothing after the end
    expect(hp(bunker)).toBe(bunkerFull);
    expect(me(w).foreclosureUntil).toBeUndefined(); // the record is gone at the end
  });

  it('a powered structure that has power loses none', () => {
    const { w, core, turret } = scene('supply');
    expect((turret.disabled[0] ?? 0) !== 0).toBe(false);
    const full = hp(turret);
    press(w, core);
    w.run(900);
    expect(hp(turret)).toBe(full);
  });

  it('a Blackout victim\'s buildings take it, powered or not, until the Blackout lifts', () => {
    const { w, core, turret, bunker } = scene('blackout');
    const t0 = hp(turret);
    const b0 = hp(bunker);
    press(w, core);
    w.run(100);
    expect(hp(turret)).toBeLessThan(t0);
    expect(hp(bunker)).toBeLessThan(b0);
    expect(hp(bunker)).toBeCloseTo(b0 - 4 * 0.02 * bunker.slots.body!.maxHealth, 3);
  });

  it('armour does not matter, it can kill, and it does not touch the launcher\'s own or an unfinished building', () => {
    const { w, core, turret } = scene('deficit');
    const own = w.make('u2050.RotaryTurret', ND, 300, 300);
    const half = w.start('u2050.RotaryTurret', FOE, 2200, 2200);
    w.world.services.economy.upkeep(ND, 100, true);
    w.run(2);
    turret.slots.body!.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: null, damageType: 'unresistable', amount: hp(turret) - 30, weapon: null }));
    expect(hp(turret)).toBe(30);
    const ownFull = hp(own);
    const halfFull = hp(half);
    press(w, core);
    w.run(100);
    expect(hp(turret)).toBe(0); // 2 percent of its maximum is more than 30
    expect(hasStatus(turret.status, 'destroyed') || hasStatus(turret.status, 'dying')).toBe(true);
    expect(hp(own)).toBe(ownFull);
    expect(hp(half)).toBe(halfFull);
  });

  it('a launch while it runs keeps the later end', () => {
    const { w, core } = scene('deficit');
    press(w, core);
    const first = me(w).foreclosureUntil!;
    w.run(300);
    w.world.enqueue({ type: 'specialPower', player: ND, objects: [core.id], power: 'u2050.Power_LeanDraw' });
    w.run(1);
    expect(me(w).foreclosureUntil!).toBe(w.world.tick + 900);
    expect(me(w).foreclosureUntil!).toBeGreaterThan(first);
  });

  it('a save in the middle reloads to the same hash, and both go on taking the same damage to the end', () => {
    const { w, core, turret } = scene('deficit');
    press(w, core);
    w.run(100);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = ndWorld(1, edit);
    b.world.restore(saved as never);
    expect(b.world.hash()).toBe(w.world.hash());
    expect(b.world.players[ND]!.foreclosureUntil).toBe(me(w).foreclosureUntil);
    for (let i = 0; i < 850; i++) {
      w.run(1);
      b.run(1);
      expect(b.world.hash(), `tick ${w.world.tick}`).toBe(w.world.hash());
    }
    expect(hp(b.world.get(turret.id)!)).toBe(hp(turret));
    expect(b.world.players[ND]!.foreclosureUntil).toBeUndefined();
  });
});
