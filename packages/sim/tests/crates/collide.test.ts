// crate.money, crate.veterancy, crate.unit on the collide pass (CrateCollide.cpp, MoneyCrateCollide.cpp, VeterancyCrateCollide.cpp,
// UnitCrateCollide.cpp; plan 6.11; docs/components/crates.md R9-R20). A unit "picks up" a crate by overlapping it after it moves.
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimEvent, SimObject } from '../../src';
import { hasStatus } from '../../src';
import { raisedLevel } from '../../src/crates/collide';
import vectors from '../vectors/crates.json';
import { baseCRuleset, makeCWorld } from '../fixtures/baseC';
import type { CWorld } from '../fixtures/baseC';

/** Moves `collector` onto the crate, so the partition sees a mover overlapping it, and steps until the collision pass has run. */
function touch(w: CWorld, collector: SimObject, crate: SimObject): SimEvent[] {
  collector.pos.x = crate.pos.x;
  collector.pos.y = crate.pos.y;
  const events = [...w.world.step().events];
  collector.pos.x += 1; // and once more, for a collector that was already there
  events.push(...w.world.step().events);
  return events;
}
const collected = (events: readonly SimEvent[]) => events.filter((e): e is Extract<SimEvent, { type: 'crateCollected' }> => e.type === 'crateCollected');
const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed');
const money = (w: CWorld, p = 1): number => w.world.players[p]?.money ?? -1;

describe('crate.money', () => {
  it('the vectors: money, the first owned upgrade\'s boost, and nothing for a boost the player does not own (GEN-C-K8)', () => {
    for (const row of vectors.collection) {
      const w = makeCWorld();
      if (row.boost !== null) w.world.players[1]?.upgrades.add(row.boost);
      const owner = row.crate === 'fx.C.EnemyCrate' ? 2 : 0; // a crate owned by the maker, so pick it up as the other side
      const crate = w.make(row.crate, owner, 400, 400);
      const unit = w.make('fx.C.Rider', 1, 300, 300);
      const events = touch(w, unit, crate);
      expect(money(w), `${row.crate} ${String(row.boost)}`).toBe(row.money);
      expect(collected(events).map((e) => [e.crate, e.by, e.kind])).toEqual([[crate.id, unit.id, 'money']]);
      expect(gone(crate)).toBe(true);
    }
  });

  it('the first matching boost counts, the boosts do not add (GEN-C-K9)', () => {
    const rs = baseCRuleset();
    const c = (rs.objects ?? []).find((o) => o.id === 'fx.C.BoostCrate') as { components: { config: { upgradedBoost: { upgrade: string; amount: number }[] } }[] };
    c.components[0]!.config.upgradedBoost = [{ upgrade: 'fx.UpgradeRadar', amount: 100 }, { upgrade: 'fx.UpgradeSupplyLines', amount: 250 }];
    const w = makeCWorld({ ruleset: rs });
    w.world.players[1]?.upgrades.add('fx.UpgradeRadar');
    w.world.players[1]?.upgrades.add('fx.UpgradeSupplyLines');
    const crate = w.make('fx.C.BoostCrate', 0);
    touch(w, w.make('fx.C.Rider', 1), crate);
    expect(money(w)).toBe(1100); // 1000 + 100, the listed-first upgrade only
  });
});

describe('who may pick a crate up (isValidToExecute)', () => {
  it('nothing neutral, nothing without AI (unless BuildingPickup), nothing dead (GEN-C-K10)', () => {
    const w = makeCWorld();
    const crate = w.make('fx.MoneyCrate', 0, 400, 400);
    expect(collected(touch(w, w.make('fx.C.Rider', 0), crate))).toEqual([]); // the neutral player
    expect(collected(touch(w, w.make('fx.C.Bunker', 1), crate))).toEqual([]); // a structure with no AI
    const dead = w.make('fx.C.Rider', 1);
    w.world.kill(dead.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
    expect(collected(touch(w, dead, crate))).toEqual([]);
    expect(gone(crate)).toBe(false);
    expect(collected(touch(w, w.make('fx.C.Rider', 1), crate))).toHaveLength(1);
  });

  it('ForbidOwnerPlayer keeps the owner of the crate from taking it (GEN-C-K11)', () => {
    const w = makeCWorld();
    const crate = w.make('fx.C.EnemyCrate', 2, 400, 400);
    expect(collected(touch(w, w.make('fx.C.Rider', 2), crate))).toEqual([]);
    expect(money(w, 2)).toBe(0);
    expect(collected(touch(w, w.make('fx.C.Rider', 1), crate))).toHaveLength(1);
    expect(money(w, 1)).toBe(500);
  });

  it('PickupScience needs the science, HumanOnly a human player (GEN-C-K12)', () => {
    const w = makeCWorld({ computer2: true });
    const sci = w.make('fx.C.ScienceCrate', 0, 400, 400);
    w.world.players[2]?.sciences.add('fx.SCIENCE_Rank2');
    expect(collected(touch(w, w.make('fx.C.Rider', 1), sci))).toHaveLength(1); // player 1 has Rank2
    const sci2 = w.make('fx.C.ScienceCrate', 0, 600, 400);
    w.world.players[2]?.sciences.delete('fx.SCIENCE_Rank2');
    expect(collected(touch(w, w.make('fx.C.Rider', 2), sci2))).toEqual([]);
    const human = w.make('fx.C.HumanCrate', 0, 800, 400);
    expect(collected(touch(w, w.make('fx.C.Rider', 2), human))).toEqual([]); // player 2 is a computer here
    expect(collected(touch(w, w.make('fx.C.Rider', 1), human))).toHaveLength(1);
  });

  it('RequiredKindOf needs every listed kind and ForbiddenKindOf excludes (GEN-C-K13)', () => {
    const w = makeCWorld();
    const crate = w.make('fx.C.KindCrate', 0, 400, 400);
    expect(collected(touch(w, w.make('fx.Tank', 1), crate))).toEqual([]); // a vehicle
    expect(collected(touch(w, w.make('fx.Ranger', 1), crate))).toHaveLength(1); // infantry + canAttack
  });

  it('a crate in the air cannot be picked up (GEN-C-K14)', () => {
    const w = makeCWorld();
    const crate = w.make('fx.MoneyCrate', 0, 400, 400);
    crate.pos.z = 20;
    expect(collected(touch(w, w.make('fx.C.Rider', 1), crate))).toEqual([]);
    crate.pos.z = 0;
    expect(collected(touch(w, w.make('fx.C.Rider', 1), crate))).toHaveLength(1);
  });
});

describe('crate.unit', () => {
  it('makes unitCount units for the collector, within 20 of it, facing as it does (GEN-C-K15)', () => {
    const w = makeCWorld();
    const crate = w.make('fx.C.UnitCrate', 0, 400, 400);
    const unit = w.make('fx.C.Rider', 1, 100, 100);
    unit.yaw = 1.25;
    const before = w.world.objects().filter((o) => o.template.id === 'fx.C.Rider').length;
    const events = touch(w, unit, crate);
    expect(collected(events).map((e) => e.kind)).toEqual(['unit']);
    const riders = w.world.objects().filter((o) => o.template.id === 'fx.C.Rider');
    expect(riders.length - before).toBe(2);
    const fresh = riders.filter((o) => o.id > unit.id);
    expect(fresh).toHaveLength(2);
    for (const f of fresh) {
      expect([f.owner, f.yaw]).toEqual([1, 1.25]);
      expect(Math.hypot(f.pos.x - unit.pos.x, f.pos.y - unit.pos.y)).toBeLessThanOrEqual(20);
    }
  });
});

describe('crate.veterancy', () => {
  it('the levels vectors: one level up, capped at heroic (GEN-C-K16)', () => {
    for (const row of vectors.levels) expect(raisedLevel(row.from as 'regular', row.gain), `${row.from} +${row.gain}`).toBe(row.to);
  });

  it('a level-up crate with no AI is inert, as in the original (GEN-C-K17)', () => {
    const w = makeCWorld();
    const crate = w.make('fx.C.LevelCrate', 0, 400, 400);
    const tank = w.make('fx.Tank', 1);
    expect(collected(touch(w, tank, crate))).toEqual([]);
    expect(tank.slots.experience!.level).toBe('regular');
    expect(gone(crate)).toBe(false);
  });

  it('a pilot that enters a vehicle of its side makes it a veteran and is used up (GEN-C-K18)', () => {
    const w = makeCWorld();
    const tank = w.make('fx.Tank', 1, 400, 400);
    const pilot = w.make('fx.C.Pilot', 1, 330, 400);
    w.world.enqueue({ type: 'enter', player: 1, objects: [pilot.id], target: tank.id });
    let level = 'regular';
    for (let i = 0; i < 300 && level === 'regular'; i++) {
      w.world.step();
      level = tank.slots.experience!.level;
    }
    expect(level).toBe('veteran');
    expect(gone(pilot)).toBe(true);
    expect(tank.slots.experience!.value).toBe(100); // the level's own threshold
  });

  it('a pilot refuses a vehicle of another side, and a heroic vehicle gains nothing so the pilot is not used up (GEN-C-K19)', () => {
    const w = makeCWorld();
    const enemy = w.make('fx.C.Truck', 2, 400, 400); // unarmed, so it does not shoot the pilot
    const a = w.make('fx.C.Pilot', 1, 330, 400);
    w.world.enqueue({ type: 'enter', player: 1, objects: [a.id], target: enemy.id });
    w.run(250);
    expect([enemy.slots.experience!.level, gone(a)]).toEqual(['regular', false]);
    const hero = w.make('fx.Tank', 1, 600, 600);
    hero.slots.experience!.setLevel('heroic');
    const b = w.make('fx.C.Pilot', 1, 530, 600);
    w.world.enqueue({ type: 'enter', player: 1, objects: [b.id], target: hero.id });
    w.run(250);
    expect([hero.slots.experience!.level, gone(b)]).toEqual(['heroic', false]);
  });

  it('AddsOwnerVeterancy: the pilot\'s own level is the number of levels it adds (GEN-C-K20)', () => {
    const rs: RulesetInput = baseCRuleset();
    const pilot = (rs.objects ?? []).find((o) => o.id === 'fx.C.Pilot') as { components: { type: string; config: Record<string, unknown> }[] };
    pilot.components.find((c) => c.type === 'crate.veterancy')!.config.addsOwnerVeterancy = true;
    const w = makeCWorld({ ruleset: rs });
    const tank = w.make('fx.Tank', 1, 400, 400);
    const p = w.make('fx.C.Pilot', 1, 330, 400);
    p.slots.experience!.setLevel('elite'); // two levels
    w.world.enqueue({ type: 'enter', player: 1, objects: [p.id], target: tank.id });
    w.run(250);
    expect(tank.slots.experience!.level).toBe('elite'); // regular + 2
    // an ordinary (regular) pilot adds none
    const tank2 = w.make('fx.Tank', 1, 700, 700);
    const p2 = w.make('fx.C.Pilot', 1, 630, 700);
    w.world.enqueue({ type: 'enter', player: 1, objects: [p2.id], target: tank2.id });
    w.run(250);
    expect(tank2.slots.experience!.level).toBe('regular');
    expect(gone(p2)).toBe(false);
  });

  it('EffectRange promotes every unit of the collector\'s player within that range of it, and nobody else (GEN-C-K21)', () => {
    const rs: RulesetInput = baseCRuleset();
    const pilot = (rs.objects ?? []).find((o) => o.id === 'fx.C.Pilot') as { components: { type: string; config: Record<string, unknown> }[] };
    pilot.components.find((c) => c.type === 'crate.veterancy')!.config.effectRange = 50;
    const w = makeCWorld({ ruleset: rs });
    const tank = w.make('fx.Tank', 1, 400, 400);
    const near = w.make('fx.Tank', 1, 430, 400);
    const far = w.make('fx.Tank', 1, 480, 400);
    const foe = w.make('fx.C.Truck', 2, 410, 420);
    const p = w.make('fx.C.Pilot', 1, 330, 400);
    w.world.enqueue({ type: 'enter', player: 1, objects: [p.id], target: tank.id });
    w.run(250);
    expect([tank, near, far, foe].map((t) => t.slots.experience!.level)).toEqual(['veteran', 'veteran', 'regular', 'regular']);
  });
});
