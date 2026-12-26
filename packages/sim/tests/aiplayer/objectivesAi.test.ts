// O10b of the 2050 objectives AI (doctrine/objectives.ts; abilities.ts `capture`, claim.ts `ClaimPass`, taps.ts `pictureOf`): the computer stops feeding lone capturers into a structure that shoots
// at them, sends enough of them together when it does go, and can retake a structure an enemy holds. The AI is the real one, driven one tick at a time as the controller drives it, on the
// four 2050 objective structures (`u2050.obj.*`) with their rules data. Each rule has a case that fails on the code before this slice (marked "base").
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectView, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { capturersNeeded, hostileGunDiscs, objectiveGuns } from '../../src/aiplayer/doctrine/objectives';
import { pictureOf } from '../../src/aiplayer/doctrine/taps';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const CANNON = 'u2050.obj.MisfireCannon';
const TOWER = 'u2050.obj.DroneTower';
const FACTORY = 'u2050.obj.WarFactory';
const SOLAR = 'u2050.obj.SolarTower';
const FACTION: Record<number, string> = { [ARGENT]: 'u2050.FactionArgent', [KILN]: 'u2050.FactionKiln', [FRAY]: 'u2050.FactionFray' };
const POWER: Record<string, string> = {
  'u2050.Warden': 'u2050.Ability_WardenCapture', 'u2050.Partisan': 'u2050.Ability_PartisanCapture', 'u2050.Stalker': 'u2050.Ability_StalkerCapture', 'u2050.Levy': 'u2050.Ability_LevyCapture',
};

/** A world with one AI of `me`'s faction (abilities on, one team that `crew` puts the units in: a unit with no team is asked again every scan), driven the way the controller drives it. */
function game(me: number) {
  const w = u2050World(5);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(me, 'normal', withDoctrine(def({ faction: FACTION[me] as string, teams: [teamDef('Squad', { units: [{ template: 'u2050.Warden', min: 1, max: 8 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: scriptedRng(), issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      w.run(1);
      ai.update(ctx());
    }
  };
  /** Ticks the world and the AI until `done`, at most `max` ticks. */
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  const team = (...us: { id: number }[]): void => {
    const inst = ai.teams.createInstance(0, true);
    for (const u of us) ai.teams.join(inst, u.id);
  };
  const presses = (power: string): Extract<Command, { type: 'specialPower' }>[] => issued.filter((c): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === power);
  const rejected = (): unknown[] => w.events.filter((e) => e.type === 'commandRejected');
  return { ...w, until, team, ai, issued, tick, presses, rejected, view: (o: SimObject) => o as unknown as ObjectView };
}
type G = ReturnType<typeof game>;

/** `n` units of `template` standing `dist` west of (800, 800), a few units apart. */
function crew(g: G, template: string, owner: number, n: number, dist: number): SimObject[] {
  const out: SimObject[] = [];
  for (let i = 0; i < n; i++) out.push(g.make(template, owner, 800 - dist, 800 + (i - n / 2) * 4));
  g.team(...out);
  return out;
}

/** The crew first, the structure once the powers are ready (a structure that shoots would kill what waits for its reload to end), so a crew at its foot starts healthy. */
function scene(g: G, template: string, owner: number, unit: string, n: number, dist: number, structureOwner = 0): { structure: SimObject; units: SimObject[] } {
  const units = crew(g, unit, owner, n, dist);
  g.run(181);
  return { structure: g.make(template, structureOwner, 800, 800), units };
}

describe('capturersNeeded: how many capturers a structure that shoots leaves one standing', () => {
  it('is 1 for a structure with no gun, a held structure that is on the capturer\'s side, and a capturer inside the cannon\'s minimum range', () => {
    const g = game(ARGENT);
    const warden = g.make('u2050.Warden', ARGENT, 740, 800);
    const factory = g.make(FACTORY, 0, 800, 800);
    const solar = g.make(SOLAR, 0, 900, 900);
    const own = g.make(TOWER, ARGENT, 1200, 1200);
    const cannon = g.make(CANNON, 0, 800, 1400);
    const beside = g.make('u2050.Warden', ARGENT, 800, 1360);
    g.run(2);
    expect([factory, solar, own].map((s) => capturersNeeded(g.ai, g.view(warden), g.view(s)))).toEqual([1, 1, 1]);
    expect(capturersNeeded(g.ai, g.view(beside), g.view(cannon)), 'stands 40 from the cannon, inside its 120 minimum range').toBe(1);
  });

  it('is infinite for a capturer that has to cross the cannon\'s ring: its shell has a blast, and a group dies to it together', () => {
    const g = game(ARGENT);
    const cannon = g.make(CANNON, 0, 800, 800);
    const warden = g.make('u2050.Warden', ARGENT, 500, 800);
    g.run(2);
    expect(capturersNeeded(g.ai, g.view(warden), g.view(cannon))).toBe(Number.POSITIVE_INFINITY);
  });

  // The count is checked against the sim: it must never be below the fewest capturers that took the structure when they all pressed together from where they stood, and it should not
  // be far above it. (Measured on the 2050 rules: the infantry captures from 200 away, the Levy's claim from beside the tower; the sim's tower kills slower than one at a time.)
  const KINDS: [string, number, number, number][] = [
    // unit, owner, distance from the tower's centre, fewest the sim lets through
    ['u2050.Warden', ARGENT, 200, 3],
    ['u2050.Partisan', FRAY, 200, 4],
    ['u2050.Stalker', ARGENT, 200, 3],
    ['u2050.Levy', KILN, 36, 3], // 4 before Kiln's +10% health: claimTime.test.ts pins that 3 take it and 2 do not
  ];
  it.each(KINDS)('%s against a drone tower: at least the %i it takes in the sim, no more than two over, and that many take it', (unit, owner, dist, measured) => {
    const g = game(owner);
    const { structure, units } = scene(g, TOWER, owner, unit, 1, dist);
    g.run(1);
    const needed = capturersNeeded(g.ai, g.view(units[0] as SimObject), g.view(structure));
    expect(needed).toBeGreaterThanOrEqual(measured);
    expect(needed).toBeLessThanOrEqual(measured + 2);
    const w = game(owner);
    const t = scene(w, TOWER, owner, unit, needed, dist);
    for (const u of t.units) w.world.enqueue({ type: 'specialPower', player: owner, objects: [u.id], power: POWER[unit] as string, target: t.structure.id } as never);
    expect(w.run(1) && w.until(() => t.structure.owner === owner, 1500), `${needed} take it`).toBe(true);
    expect(t.units.some((u) => w.world.get(u.id) !== undefined), 'one stands to the end').toBe(true);
  });
});

describe('the capture rule: no lone capturer into a structure that shoots', () => {
  it('base: a lone Warden beside an unheld drone tower is given no capture order, and lives', () => {
    const g = game(ARGENT);
    const { structure: tower, units: [warden] } = scene(g, TOWER, ARGENT, 'u2050.Warden', 1, 200);
    g.tick(240);
    expect(g.presses(POWER['u2050.Warden'] as string)).toEqual([]);
    expect(g.world.get((warden as SimObject).id), 'it lives').toBeDefined();
    expect(tower.owner).toBe(0);
  });

  it('base: Wardens together take the tower, in one order, and one of them stands to the end', () => {
    const g = game(ARGENT);
    const { structure: tower, units: us } = scene(g, TOWER, ARGENT, 'u2050.Warden', 4, 200);
    expect(g.until(() => g.presses(POWER['u2050.Warden'] as string).length > 0, 60), 'the rule presses').toBe(true);
    g.tick(1);
    const presses = g.presses(POWER['u2050.Warden'] as string);
    expect(presses).toHaveLength(1);
    expect(presses[0]).toMatchObject({ target: tower.id });
    expect([...(presses[0] as { objects: number[] }).objects].sort((a, b) => a - b)).toEqual(us.map((u) => u.id).sort((a, b) => a - b));
    expect(g.until(() => tower.owner === ARGENT, 1500), 'the tower is the AI\'s').toBe(true);
    expect(us.some((u) => g.world.get(u.id) !== undefined)).toBe(true);
    expect(g.rejected()).toEqual([]);
  });

  it('three Wardens are not enough for the tower (four are: the crew is spread, and the last to arrive is shot at from the first\'s arrival): no order', () => {
    const g = game(ARGENT);
    scene(g, TOWER, ARGENT, 'u2050.Warden', 3, 200);
    g.tick(240);
    expect(g.presses(POWER['u2050.Warden'] as string)).toEqual([]);
  });

  it('a lone Warden still takes a factory and a solar tower (no gun), as before', () => {
    for (const template of [FACTORY, SOLAR]) {
      const g = game(ARGENT);
      const { structure: s } = scene(g, template, ARGENT, 'u2050.Warden', 1, 200);
      expect(g.until(() => s.owner === ARGENT, 1500), template).toBe(true);
    }
  });

  it('base: a Warden inside the cannon\'s minimum range retakes it from an enemy; one outside, in its ring, is left alone', () => {
    const inside = game(ARGENT);
    const { structure: held } = scene(inside, CANNON, ARGENT, 'u2050.Warden', 1, 40, KILN);
    expect(inside.until(() => held.owner === ARGENT, 1500), 'retaken').toBe(true);
    const outside = game(ARGENT);
    const { structure: cannon } = scene(outside, CANNON, ARGENT, 'u2050.Warden', 1, 300, KILN);
    outside.tick(240);
    expect(outside.presses(POWER['u2050.Warden'] as string)).toEqual([]);
    expect(cannon.owner).toBe(KILN);
  });

  it('base: the unheld cannon counts as a gun that defends what is near it: a factory 150 from it is left alone', () => {
    const g = game(ARGENT);
    scene(g, CANNON, ARGENT, 'u2050.Warden', 1, -350); // the Warden stands at 1150: 350 from the cannon at 800
    const factory = g.make(FACTORY, 0, 950, 800); // 150 from the cannon, 200 from the Warden
    g.tick(240);
    expect(g.presses(POWER['u2050.Warden'] as string)).toEqual([]);
    expect(factory.owner).toBe(0);
  });
});

describe('the claim pass: no lone Levy into a structure that shoots, and an enemy\'s structure is a target', () => {
  it('base: a lone Levy at the foot of an unheld drone tower is not sent, two are not, three are, and the claim lands', () => {
    for (const [n, sent] of [[1, false], [2, false], [3, true]] as const) {
      const g = game(KILN);
      const { structure: tower, units: levies } = scene(g, TOWER, KILN, 'u2050.Levy', n, 36);
      g.tick(60);
      expect(g.presses(POWER['u2050.Levy'] as string).length > 0, `${n} Levies`).toBe(sent);
      if (!sent) {
        expect(tower.owner).toBe(0);
        continue;
      }
      expect(g.presses(POWER['u2050.Levy'] as string).map((c) => c.objects[0]).sort()).toEqual(levies.map((l) => l.id).sort());
      expect(g.until(() => tower.owner === KILN, 1500), 'the tower is Kiln\'s').toBe(true);
      expect(g.rejected()).toEqual([]);
    }
  });

  it('base: a Levy inside the cannon\'s minimum range claims it alone; one outside, in its ring, does not', () => {
    const inside = game(KILN);
    const { structure: cannon } = scene(inside, CANNON, KILN, 'u2050.Levy', 1, 40);
    expect(inside.until(() => cannon.owner === KILN, 1500), 'claimed').toBe(true);
    const outside = game(KILN);
    scene(outside, CANNON, KILN, 'u2050.Levy', 1, 300);
    outside.tick(240);
    expect(outside.presses(POWER['u2050.Levy'] as string)).toEqual([]);
  });

  it('base: a Levy takes a structure an enemy holds: a factory of Argent\'s, and Argent\'s cannon from inside its minimum range', () => {
    const g = game(KILN);
    const { structure: factory } = scene(g, FACTORY, KILN, 'u2050.Levy', 1, 60, ARGENT);
    expect(g.until(() => factory.owner === KILN, 2000), 'the factory changes hands').toBe(true);
    const c = game(KILN);
    const { structure: cannon } = scene(c, CANNON, KILN, 'u2050.Levy', 1, 40, ARGENT);
    expect(c.until(() => cannon.owner === KILN, 2000), 'the cannon changes hands').toBe(true);
  });

  it('a structure of an ally or of the AI itself is left alone', () => {
    const g = game(KILN);
    const { structure: own } = scene(g, FACTORY, KILN, 'u2050.Levy', 1, 60, KILN);
    g.tick(120);
    expect(g.presses(POWER['u2050.Levy'] as string)).toEqual([]);
    expect(own.owner).toBe(KILN);
  });
});

describe('the picture the hackers plan routes with', () => {
  it('base: an unheld cannon and an unheld drone tower are guns, with their own radius counted; a factory is not', () => {
    const g = game(ARGENT);
    const cannon = g.make(CANNON, 0, 800, 800);
    const tower = g.make(TOWER, 0, 2000, 800);
    g.make(FACTORY, 0, 3000, 800);
    g.run(2);
    g.tick(1);
    expect(objectiveGuns(g.ai).map((o) => o.id)).toEqual([cannon.id, tower.id]);
    // the range, the box's bounding radius and the 40 margin
    const discs = pictureOf(g.ai, []).guns;
    expect(discs).toHaveLength(2);
    expect(discs[0]).toMatchObject({ x: 800, y: 800 });
    expect(discs[0]?.r).toBeCloseTo(480 + Math.hypot(cannon.geometry.majorRadius, cannon.geometry.minorRadius) + 40, 1);
    expect(discs[1]).toMatchObject({ x: 2000, y: 800 });
    expect(discs[1]?.r).toBeCloseTo(180 + Math.hypot(tower.geometry.majorRadius, tower.geometry.minorRadius) + 40, 1);
    expect(hostileGunDiscs(g.ai, 40)).toEqual([...discs]);
  });

  it('a cannon the AI holds is no gun for it, and the enemy-held one is a gun once, not twice', () => {
    const g = game(ARGENT);
    g.make(CANNON, ARGENT, 800, 800);
    const theirs = g.make(CANNON, KILN, 2000, 800);
    g.run(2);
    g.tick(1);
    expect(objectiveGuns(g.ai).map((o) => o.id)).toEqual([theirs.id]);
    expect(pictureOf(g.ai, [g.view(theirs)]).guns).toHaveLength(1);
  });
});
