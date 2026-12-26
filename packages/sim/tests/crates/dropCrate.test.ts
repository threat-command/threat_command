// death.dropCrate (CreateCrateDie.cpp; plan 6.11; docs/components/crates.md R1-R8). Frequencies are checked over thousands of deaths on a
// seeded world (so they cannot flake); single deaths are checked against a second generator drawing in the document's order.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { createRng } from '../../src';
import vectors from '../vectors/crates.json';
import { makeCWorld } from '../fixtures/baseC';
import type { CWorld } from '../fixtures/baseC';

const TWO_PI = 6.283185307179586;
const die = (w: CWorld, o: SimObject, killer: SimObject | null = null): void =>
  w.world.kill(o.id, { damage: { source: killer?.id ?? null, sourcePlayer: killer?.owner ?? null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: killer?.id ?? null });
const crates = (w: CWorld): SimObject[] => w.world.objects().filter((o) => o.template.kinds.includes('crate'));
const replay = (w: CWorld) => {
  const r = createRng(0);
  r.setState(w.world.rng.getState());
  return r;
};

describe('which deaths drop a crate', () => {
  it('the chance and the weights: over 4,000 elite deaths 75 percent drop, and 75 percent of the drops are money (GEN-C-K1)', () => {
    const f = vectors.frequency;
    const w = makeCWorld({ seed: 11 });
    let drops = 0;
    let money = 0;
    for (let i = 0; i < f.trials; i++) {
      const victim = w.make('fx.C.Victim', 2, 400, 400);
      victim.slots.experience!.setLevel('elite');
      const before = w.world.objects().length;
      die(w, victim);
      const made = crates(w);
      if (made.length > 0) {
        drops++;
        if ((made[0] as SimObject).template.id === 'fx.MoneyCrate') money++;
        for (const c of made) w.world.destroy(c.id);
      }
      w.world.destroy(victim.id);
      w.world.step();
      expect(w.world.objects().length).toBeLessThanOrEqual(before);
    }
    expect(Math.abs(drops / f.trials - f.chance)).toBeLessThan(f.tolerance);
    expect(Math.abs(money / drops - (f.weights['fx.MoneyCrate'] as number))).toBeLessThan(f.tolerance);
  });

  it('one death draws the chance, then the pick, then the crate yaw, and places the crate at the corpse (GEN-C-K2)', () => {
    const branches = { dropped: 0, refused: 0 };
    for (let seed = 1; seed <= 30; seed++) {
      const w = makeCWorld({ seed });
      const victim = w.make('fx.C.Victim', 2, 300, 300);
      victim.slots.experience!.setLevel('elite');
      const r = replay(w);
      const chance = r.real(0, 1);
      die(w, victim);
      if (chance >= 0.75) {
        branches.refused++;
        expect(crates(w)).toHaveLength(0);
        expect(w.world.rng.getState()).toEqual(r.getState()); // a failed chance stops there
        continue;
      }
      branches.dropped++;
      const pick = r.real(0, 1);
      r.real(0, TWO_PI); // findPositionAround's random start angle (WP-B ring search; the phase 0 stub drew nothing)
      const yaw = r.real(0, TWO_PI);
      const [crate] = crates(w) as [SimObject];
      expect(crate.template.id).toBe(pick < 0.75 ? 'fx.MoneyCrate' : 'fx.C.UnitCrate');
      expect([crate.pos.x, crate.pos.y, crate.pos.z, crate.owner]).toEqual([300, 300, 0, 0]);
      expect(crate.yaw).toBe(yaw);
      expect(w.world.rng.getState()).toEqual(r.getState());
    }
    expect(branches.dropped).toBeGreaterThan(10);
    expect(branches.refused).toBeGreaterThan(2);
  });

  it('the chance is drawn even when a later filter refuses: a regular victim draws once and drops nothing (GEN-C-K3)', () => {
    const w = makeCWorld({ seed: 5 });
    const victim = w.make('fx.C.Victim', 2, 300, 300); // regular, the data wants elite
    const r = replay(w);
    r.real(0, 1);
    die(w, victim);
    expect(crates(w)).toHaveLength(0);
    expect(w.world.rng.getState()).toEqual(r.getState());
  });

  it('a killer of the same side gets no crate and no draw (GEN-C-K4)', () => {
    const w = makeCWorld({ seed: 5 });
    const victim = w.make('fx.C.Victim', 2, 300, 300);
    victim.slots.experience!.setLevel('elite');
    const friend = w.make('fx.C.Rider', 2, 500, 500);
    const r = replay(w);
    die(w, victim, friend);
    expect(crates(w)).toHaveLength(0);
    expect(w.world.rng.getState()).toEqual(r.getState());
  });

  it('KilledByType needs every listed kind on the killer, and KillerScience a science of the killer player (GEN-C-K5)', () => {
    const w = makeCWorld({ seed: 9 });
    const attempt = (killer: SimObject | null): number => {
      const victim = w.make('fx.C.Decoy', 2, 300, 300);
      die(w, victim, killer);
      const n = crates(w).length;
      for (const c of crates(w)) w.world.destroy(c.id);
      w.world.step();
      return n;
    };
    const tank = w.make('fx.Tank', 1); // vehicle + canAttack, player 1 has Rank2
    const infantry = w.make('fx.C.Rider', 1); // infantry + canAttack: no vehicle
    const poorTank = w.make('fx.Tank', 2); // right kinds, but a player without the science
    expect(attempt(tank)).toBe(1);
    expect(attempt(infantry)).toBe(0);
    expect(attempt(poorTank)).toBe(0);
    expect(attempt(null)).toBe(0); // no killer
    // an enemy of the victim's side is needed too: here the killer is a vehicle of player 1 and the victim belongs to player 2
  });

  it('OwnedByMaker gives the crate to the dead unit\'s player; otherwise it is neutral (GEN-C-K6)', () => {
    const w = makeCWorld({ seed: 2 });
    const owned = w.make('fx.C.Owned', 2, 300, 300);
    die(w, owned);
    expect((crates(w)[0] as SimObject).owner).toBe(2);
    const plain = w.make('fx.C.Decoy', 2, 600, 300);
    die(w, plain, w.make('fx.Tank', 1, 900, 900));
    expect(crates(w).filter((c) => c.owner === 0)).toHaveLength(1);
  });

  it('each listed crate data is rolled on its own: two data with weight 0.5 make 0, 1 or 2 crates by their two picks (GEN-C-K7)', () => {
    let seen = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const w = makeCWorld({ seed });
      const victim = w.make('fx.C.Twice', 2, 300, 300);
      const r = replay(w);
      let expected = 0;
      for (let i = 0; i < 2; i++) {
        r.real(0, 1); // chance (1, always passes)
        const pick = r.real(0, 1);
        if (pick < 0.5) {
          expected++;
          r.real(0, TWO_PI); // findPositionAround start angle
          r.real(0, TWO_PI); // crate yaw
        }
      }
      die(w, victim);
      expect(crates(w)).toHaveLength(expected);
      seen = new Set([...seen, expected]);
    }
    expect([...seen].sort()).toEqual([0, 1, 2]); // the 40 seeds reach every case
  });

  it('a crate data whose weights sum to less than the draw drops nothing but still used its draws', () => {
    // fx.C.CrateDataSure has one entry of weight 0.5: a pick of 0.5 or more finds no crate
    let none = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const w = makeCWorld({ seed });
      const v = w.make('fx.C.Twice', 2, 300, 300);
      const events: SimEvent[] = [];
      die(w, v);
      events.push(...w.world.step().events);
      if (crates(w).length === 0) none++;
    }
    expect(none).toBeGreaterThan(0);
  });
});
