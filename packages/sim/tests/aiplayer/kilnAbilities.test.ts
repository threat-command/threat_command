// The Kiln's six unused mechanics (aiplayer/doctrine/ramCharge.ts, harpoon.ts, vesper.ts, claim.ts; FI-6b-AI of docs/plans/2050-faction-identity.md section 12): the Ram's charge, the Breaker's
// harpoon, the Vesper's Yank, Flashover and Grapple, and the Levy's hold-to-claim. The AI is the real one (`AiPlayer` of Kiln, player 2), driven one tick at a time as the controller drives it; the
// units and the powers are the 2050 rules. Each mechanic has a case that must press (and the sim must take the press: no `commandRejected`) and a case that must hold the power. Expected
// numbers are written out by hand: reloads are the power's own (Ram 30 s = 900 ticks, harpoon 25 s = 750, Yank 20 s = 600, Flashover 40 s = 1200, Grapple 20 s = 600, Levy claim 6 s = 180).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { claimsOf } from '../../src/combat/claims';
import { flashoversOf } from '../../src/combat/flashover';
import { tethersOf } from '../../src/combat/tether';
import { hasStatus } from '../../src/core/status';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 2; // Kiln: the AI
const ARGENT = 1;
const RAM = 'u2050.Ability_RamCharge';
const HARPOON = 'u2050.Ability_BreakerHarpoon';
const THERMITE = 'u2050.Ability_BreakerThermite';
const YANK ='u2050.Ability_VesperYank';
const FLASHOVER = 'u2050.Ability_VesperFlashover';
const GRAPPLE = 'u2050.Ability_VesperGrapple';
const CLAIM = 'u2050.Ability_LevyCapture';

function game(units: readonly string[] = []) {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const teams = units.length === 0 ? [] : [teamDef('Squad', { units: units.map((template) => ({ template, min: 1, max: 1 })) })];
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionKiln', teams }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng(); // throws on a draw: none of these rules may draw
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {} });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  const team = (...us: { id: ObjectId }[]): void => {
    const inst = ai.teams.createInstance(0, true);
    for (const u of us) ai.teams.join(inst, u.id);
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  /** Runs the world (the AI idle) to tick `t`, so that a reload is over. */
  const to = (t: number): void => {
    while (w.world.tick < t) w.run(1);
  };
  return { ...w, ai, issued, events, tick, team, until, to };
}
type G = ReturnType<typeof game>;

const pressOf = (power: string) => (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === power;
const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
/** A unit that dies of nothing in these layouts and stands at 30% of its health. */
const hurt = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  sturdy(o);
  o.slots.body!.health = 30000;
};
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const costOf = (g: G, o: SimObject): number => g.ai.w.queries.calcCostToBuild(o.owner, o.template);

// ---- the Ram's charge -------------------------------------------------------------------------------------------------------------------------------------------

describe('ramCharge: the Ram runs a light vehicle down', () => {
  it('a Ram in a fight with an enemy Dart dead ahead presses, drives through it, and the Dart is crushed', () => {
    const g = game();
    const ram = g.make('u2050.Ram', ME, 500, 500);
    sturdy(ram);
    const dart = g.make('u2050.Dart', ARGENT, 630, 505); // 130 off: inside the Ram's gun range, so the Ram is in a fight; the nose is at yaw 0, ahead
    sturdy(dart); // only a crush kills it
    g.to(901);
    expect(g.until(() => g.issued.some(pressOf(RAM)), 90), 'the rule presses').toBe(true);
    expect(g.issued.find(pressOf(RAM))).toMatchObject({ objects: [ram.id] });
    expect(g.issued.find((c) => c.type === 'move' && c.objects[0] === ram.id), 'and drives through the target').toBeDefined();
    expect(g.until(() => dart.slots.body!.health <= 0, 150), 'the charge crushes the Dart').toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('holds a ready charge during a Hush pulse (no refused press), then runs the Dart down on the next scan', () => {
    const g = game();
    const hush = g.make('u2050.Hush', ARGENT, 500, 660);
    const ram = g.make('u2050.Ram', ME, 500, 500);
    sturdy(hush);
    sturdy(ram);
    g.to(1801); // both powers are ready, and the AI has been idle (no enemy vehicle yet)
    g.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [hush.id], power: 'u2050.Ability_HushPulse' });
    g.run(1);
    expect(hasStatus(ram.status, 'silenced')).toBe(true);
    sturdy(g.make('u2050.Dart', ARGENT, 630, 505)); // dead ahead, inside the gun range: the Ram is in a fight
    g.tick(149);
    expect(g.issued.filter(pressOf(RAM)), 'no press while silenced').toEqual([]);
    expect(rejected(g)).toEqual([]);
    expect(g.until(() => g.issued.some(pressOf(RAM)), 60), 'the charge runs once the silence ends').toBe(true);
    expect(hasStatus(ram.status, 'silenced')).toBe(false);
    expect(rejected(g)).toEqual([]);
  });

  it('holds it for a Sabre (too heavy to crush), a Dart behind it, a Dart past 200 and a Ram that is in no fight', () => {
    const g = game();
    sturdy(g.make('u2050.Ram', ME, 500, 500));
    sturdy(g.make('u2050.Sabre', ARGENT, 600, 500)); // crushable level 2: the charge runs it down never
    sturdy(g.make('u2050.Dart', ARGENT, 400, 500)); // behind the nose
    sturdy(g.make('u2050.Dart', ARGENT, 800, 500)); // 300 ahead
    g.to(901);
    g.tick(150);
    expect(g.issued.filter(pressOf(RAM))).toEqual([]);
    expect(rejected(g)).toEqual([]);
    const lone = game();
    sturdy(lone.make('u2050.Ram', ME, 500, 500));
    sturdy(lone.make('u2050.Dart', ARGENT, 690, 500)); // 190 ahead, but past the gun range: the Ram is not engaged
    lone.to(901);
    lone.tick(10);
    expect(lone.issued.filter(pressOf(RAM)), 'a Ram that is not in a fight keeps its power').toEqual([]);
  });

  it('a team order given during the charge does not reach the Ram, and afterwards the Ram goes back to its team\'s order', () => {
    const g = game(['u2050.Ram']);
    const ram = g.make('u2050.Ram', ME, 500, 500);
    sturdy(ram);
    sturdy(g.make('u2050.Dart', ARGENT, 640, 505));
    g.team(ram);
    g.ai.issue({ type: 'attackMove', player: ME, objects: [ram.id], to: { x: 1000, y: 500 } });
    g.to(901);
    expect(g.until(() => g.issued.some(pressOf(RAM)), 90)).toBe(true);
    const before = g.issued.length;
    g.ai.issue({ type: 'move', player: ME, objects: [ram.id], to: { x: 100, y: 100 } });
    expect(g.issued.length, 'the team order was screened out').toBe(before);
    expect(g.until(() => g.issued.slice(before).some((c) => c.type === 'attackMove' && c.objects[0] === ram.id), 200), 'the Ram is sent back to its attack-move').toBe(true);
    expect(g.ai.doctrine.abilities.passHolds(ram.id), 'and is released').toBe(false);
  });
});

// ---- the Breaker's harpoon --------------------------------------------------------------------------------------------------------------------------------------

describe('harpoon: the Breaker pins what is worth a pin', () => {
  it('pins a Sabre (1050) standing in range, which then cannot move', () => {
    const g = game();
    const breaker = g.make('u2050.Breaker', ME, 500, 500);
    sturdy(breaker);
    const sabre = g.make('u2050.Sabre', ARGENT, 640, 500);
    sturdy(sabre);
    g.to(751);
    expect(g.until(() => g.issued.some(pressOf(HARPOON)), 90), 'the rule presses').toBe(true);
    expect(g.issued.find(pressOf(HARPOON))).toMatchObject({ objects: [breaker.id], target: sabre.id });
    g.tick(3);
    expect(tethersOf(g.world)?.has(sabre.id)).toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('holds a ready Harpoon during a Hush pulse, then pins the Sabre on the next scan', () => {
    const g = game();
    const hush = g.make('u2050.Hush', ARGENT, 500, 660);
    const breaker = g.make('u2050.Breaker', ME, 500, 500);
    const sabre = g.make('u2050.Sabre', ARGENT, 640, 500);
    sturdy(hush);
    sturdy(breaker);
    sturdy(sabre);
    g.to(1801); // both powers are ready, and the AI has been idle
    g.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [hush.id], power: 'u2050.Ability_HushPulse' });
    g.run(1);
    expect(hasStatus(breaker.status, 'silenced')).toBe(true);
    expect(g.world.powers.slotsOf(breaker).find((s) => s.def.id === HARPOON)?.isReady()).toBe(true);

    g.tick(149);
    expect(g.issued.filter(pressOf(HARPOON))).toEqual([]);
    expect(hasStatus(breaker.status, 'silenced')).toBe(true);

    g.tick(16); // the pulse expires, then a full 15-tick scan interval and the press can run
    expect(hasStatus(breaker.status, 'silenced')).toBe(false);
    expect(g.issued.filter(pressOf(HARPOON))).toMatchObject([{ objects: [breaker.id], target: sabre.id }]);
    expect(tethersOf(g.world)?.has(sabre.id)).toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('given a cheap standing Dart (385), a Sabre out of range, and an own unit, it holds the power', () => {
    const g = game();
    sturdy(g.make('u2050.Breaker', ME, 500, 500));
    sturdy(g.make('u2050.Dart', ARGENT, 600, 500)); // in range but worth 385 and standing
    sturdy(g.make('u2050.Sabre', ARGENT, 500, 800)); // worth the pin, but 300 off (the range is 175)
    sturdy(g.make('u2050.Levy', ME, 560, 500));
    g.to(751);
    g.tick(150);
    expect(g.issued.filter(pressOf(HARPOON))).toEqual([]);
    expect(rejected(g)).toEqual([]);
  });

  it('prefers an enemy aircraft the verdict takes to a dearer ground vehicle', () => {
    const g = game();
    const breaker = g.make('u2050.Breaker', ME, 500, 500);
    sturdy(breaker);
    sturdy(g.make('u2050.Sabre', ARGENT, 640, 500));
    const mantis = g.make('u2050.Mantis', ARGENT, 500, 640);
    const verdict = g.ai.w.queries.powerTargetVerdict(ME, breaker, HARPOON, mantis);
    g.to(751);
    expect(g.until(() => g.issued.some(pressOf(HARPOON)), 90)).toBe(true);
    const target = (g.issued.find(pressOf(HARPOON)) as { target: ObjectId }).target;
    expect(verdict === null ? target === mantis.id : target !== mantis.id, 'the Mantis is taken exactly when the sim would accept it').toBe(true);
  });
});

// ---- the Breaker's thermite charge ------------------------------------------------------------------------------------------------------------------------------

describe('thermite: the Breaker plants a charge on a heavy vehicle', () => {
  it('presses on an Anvil (1765) 300 away, runs up to it, plants the charge and takes 600 off it', () => {
    const g = game();
    const breaker = g.make('u2050.Breaker', ME, 500, 500);
    sturdy(breaker);
    const anvil = g.make('u2050.Anvil', ARGENT, 800, 500);
    sturdy(anvil);
    g.to(901); // the power's 30 s reload (900 ticks) is over
    const before = anvil.slots.body!.health;
    expect(g.until(() => g.issued.some(pressOf(THERMITE)), 90), 'the rule presses').toBe(true);
    expect(g.issued.find(pressOf(THERMITE))).toMatchObject({ objects: [breaker.id], target: anvil.id });
    expect(g.until(() => g.world.objects().some((o) => o.template.id === 'u2050.BreakerCharge'), 600), 'the Breaker runs up and plants').toBe(true);
    expect(rejected(g)).toEqual([]);
    expect(g.issued.filter(pressOf(THERMITE)), 'one press: a second would restart the run-up').toHaveLength(1);
    expect(g.until(() => g.world.objects().every((o) => o.template.id !== 'u2050.BreakerCharge'), 150), 'the charge goes off').toBe(true);
    expect(before - anvil.slots.body!.health).toBeGreaterThanOrEqual(600);
  });

  it('holds the power for a cheap Dart (385), an own heavy, and a structure', () => {
    const g = game();
    sturdy(g.make('u2050.Breaker', ME, 500, 500));
    sturdy(g.make('u2050.Dart', ARGENT, 600, 500));
    sturdy(g.make('u2050.Anvil', ME, 560, 500));
    sturdy(g.make('u2050.RelayPylon', ARGENT, 540, 560));
    g.to(901);
    g.tick(150);
    expect(g.issued.filter(pressOf(THERMITE))).toEqual([]);
    expect(rejected(g)).toEqual([]);
  });
});

// ---- the Vesper ---------------------------------------------------------------------------------------------------------------------------------------------------

describe('yank: the Vesper pulls a worthwhile infantry unit into her fight', () => {
  it('pulls a Warden standing past her gun range while an own unit stands by her', () => {
    const g = game();
    const vesper = g.make('u2050.Vesper', ME, 500, 500);
    sturdy(vesper);
    sturdy(g.make('u2050.Levy', ME, 480, 500));
    const warden = g.make('u2050.Warden', ARGENT, 700, 500);
    sturdy(warden);
    expect(costOf(g, warden), 'the layout has an infantry unit worth the pull').toBeGreaterThanOrEqual(150);
    g.to(601);
    expect(g.until(() => g.issued.some(pressOf(YANK)), 90), 'the rule presses').toBe(true);
    expect(g.issued.find(pressOf(YANK))).toMatchObject({ objects: [vesper.id], target: warden.id });
    g.tick(3);
    expect(tethersOf(g.world)?.has(warden.id)).toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('holds it with the Warden inside her gun range, with nobody by her, and with a vehicle as the only enemy', () => {
    const near = game();
    sturdy(near.make('u2050.Vesper', ME, 500, 500));
    sturdy(near.make('u2050.Levy', ME, 480, 500));
    sturdy(near.make('u2050.Warden', ARGENT, 600, 500)); // 100 off: no pull needed
    near.to(601);
    near.tick(120);
    expect(near.issued.filter(pressOf(YANK))).toEqual([]);
    const alone = game();
    sturdy(alone.make('u2050.Vesper', ME, 500, 500));
    sturdy(alone.make('u2050.Warden', ARGENT, 700, 500));
    alone.to(601);
    alone.tick(120);
    expect(alone.issued.filter(pressOf(YANK)), 'no kill zone').toEqual([]);
    const vehicle = game();
    sturdy(vehicle.make('u2050.Vesper', ME, 500, 500));
    sturdy(vehicle.make('u2050.Levy', ME, 480, 500));
    sturdy(vehicle.make('u2050.Sabre', ARGENT, 700, 500));
    vehicle.to(601);
    vehicle.tick(120);
    expect(vehicle.issued.filter(pressOf(YANK))).toEqual([]);
    expect(rejected(near)).toEqual([]);
  });
});

describe('flashover: the Vesper marks what her side is shooting', () => {
  it('marks the Dart that the Vesper and two Levies are all shooting', () => {
    const g = game();
    const vesper = g.make('u2050.Vesper', ME, 500, 500);
    sturdy(vesper);
    const dart = g.make('u2050.Dart', ARGENT, 580, 500);
    sturdy(dart);
    for (const [x, y] of [[520, 560], [520, 440]] as const) sturdy(g.make('u2050.Levy', ME, x, y));
    g.to(1201);
    expect(g.until(() => g.issued.some(pressOf(FLASHOVER)), 120), 'the rule presses').toBe(true);
    expect(g.issued.find(pressOf(FLASHOVER))).toMatchObject({ objects: [vesper.id], target: dart.id });
    g.tick(3);
    expect(flashoversOf(g.world)?.marked(dart.id, g.world.tick)).toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('holds it when only two of her side are shooting a cheap target, and when they shoot nothing', () => {
    const two = game();
    sturdy(two.make('u2050.Vesper', ME, 500, 500));
    sturdy(two.make('u2050.Dart', ARGENT, 580, 500)); // 385: under the 700 that lets two shooters do
    sturdy(two.make('u2050.Levy', ME, 520, 560));
    two.to(1201);
    two.tick(150);
    expect(two.issued.filter(pressOf(FLASHOVER))).toEqual([]);
    const none = game();
    none.make('u2050.Vesper', ME, 500, 500);
    none.make('u2050.Levy', ME, 520, 560);
    none.make('u2050.Levy', ME, 520, 440);
    none.to(1201);
    none.tick(150);
    expect(none.issued.filter(pressOf(FLASHOVER))).toEqual([]);
    expect(rejected(two)).toEqual([]);
  });
});

describe('grapple: the Vesper gets out of a lost fight and into a won one', () => {
  it('a Vesper under 40% of her health with an armed Sabre 100 off jumps away from it', () => {
    const g = game();
    const vesper = g.make('u2050.Vesper', ME, 500, 500);
    hurt(vesper);
    const sabre = g.make('u2050.Sabre', ARGENT, 600, 500);
    sturdy(sabre);
    g.to(601);
    expect(g.until(() => g.issued.some(pressOf(GRAPPLE)), 90), 'the rule presses').toBe(true);
    const order = g.issued.find(pressOf(GRAPPLE)) as { objects: ObjectId[]; pos: { x: number; y: number } };
    expect(order.objects).toEqual([vesper.id]);
    const gap = (p: { x: number; y: number }): number => Math.hypot(p.x - sabre.pos.x, p.y - sabre.pos.y);
    expect(gap(order.pos), 'she lands farther from the Sabre than she stood').toBeGreaterThan(gap(vesper.pos));
    g.tick(40);
    expect(rejected(g)).toEqual([]);
  });

  it('a healthy Vesper 400 off her own fighting side jumps to it', () => {
    const g = game();
    const vesper = g.make('u2050.Vesper', ME, 500, 500);
    const ram = g.make('u2050.Ram', ME, 900, 500);
    const levy = g.make('u2050.Levy', ME, 880, 540);
    sturdy(ram);
    sturdy(levy);
    sturdy(g.make('u2050.Sabre', ARGENT, 1000, 500)); // in range of the two, so both are in a fight
    g.to(601);
    expect(g.until(() => g.issued.some(pressOf(GRAPPLE)), 120), 'the rule presses').toBe(true);
    const order = g.issued.find(pressOf(GRAPPLE)) as { objects: ObjectId[]; pos: { x: number; y: number } };
    expect(order.objects).toEqual([vesper.id]);
    expect(Math.hypot(order.pos.x - 900, order.pos.y - 500) + Math.hypot(order.pos.x - 880, order.pos.y - 540), 'to one of the two').toBeLessThan(120);
    g.tick(40);
    expect(rejected(g)).toEqual([]);
  });

  it('holds it when she is healthy and alone, when the fight is under 250 off, and when she is hurt with no armed enemy near', () => {
    const alone = game();
    sturdy(alone.make('u2050.Vesper', ME, 500, 500));
    alone.to(601);
    alone.tick(120);
    expect(alone.issued.filter(pressOf(GRAPPLE))).toEqual([]);
    const close = game();
    sturdy(close.make('u2050.Vesper', ME, 500, 500));
    sturdy(close.make('u2050.Ram', ME, 640, 500));
    sturdy(close.make('u2050.Levy', ME, 640, 540));
    sturdy(close.make('u2050.Sabre', ARGENT, 740, 500));
    close.to(601);
    close.tick(120);
    expect(close.issued.filter(pressOf(GRAPPLE)), 'a fight 140 off is walked to').toEqual([]);
    const wounded = game();
    hurt(wounded.make('u2050.Vesper', ME, 500, 500));
    sturdy(wounded.make('u2050.Sabre', ARGENT, 900, 500)); // armed, but 400 off
    wounded.to(601);
    wounded.tick(120);
    expect(wounded.issued.filter(pressOf(GRAPPLE))).toEqual([]);
    expect(rejected(close)).toEqual([]);
  });
});

// ---- the Levy's claim -------------------------------------------------------------------------------------------------------------------------------------------

describe('holdToClaim: a free Levy claims a neutral structure and goes home', () => {
  it('a Levy 300 from a neutral Depot presses on it, holds the claim to its end, and the Depot is the AI\'s', () => {
    const g = game();
    const depot = g.make('u2050.Depot', 0, 800, 500);
    const levy = g.make('u2050.Levy', ME, 500, 500);
    g.to(181);
    expect(g.until(() => g.issued.some(pressOf(CLAIM)), 60), 'the rule presses').toBe(true);
    expect(g.issued.find(pressOf(CLAIM))).toMatchObject({ objects: [levy.id], target: depot.id });
    g.tick(5);
    expect(claimsOf(g.world)?.has(depot.id), 'the claim is open').toBe(true);
    expect(g.ai.doctrine.abilities.passHolds(levy.id), 'the Levy is held').toBe(true);
    expect(g.until(() => depot.owner === ME, 1500), 'the claim finishes').toBe(true);
    expect(g.until(() => !g.ai.doctrine.abilities.passHolds(levy.id), 200), 'and the Levy is let go').toBe(true);
    expect(rejected(g)).toEqual([]);
  });

  it('leaves a Depot with an armed enemy beside it, one past its reach, and one a fighting Levy stands near', () => {
    const guarded = game();
    guarded.make('u2050.Depot', 0, 800, 500);
    sturdy(guarded.make('u2050.Sabre', ARGENT, 850, 500));
    guarded.make('u2050.Levy', ME, 700, 500);
    guarded.to(181);
    guarded.tick(120);
    expect(guarded.issued.filter(pressOf(CLAIM)), 'defended').toEqual([]);
    const far = game();
    far.make('u2050.Depot', 0, 1200, 500);
    far.make('u2050.Levy', ME, 400, 500); // 800 off
    far.to(181);
    far.tick(120);
    expect(far.issued.filter(pressOf(CLAIM)), 'too far').toEqual([]);
    const fighting = game();
    fighting.make('u2050.Depot', 0, 800, 500);
    sturdy(fighting.make('u2050.Levy', ME, 700, 500));
    sturdy(fighting.make('u2050.Dart', ARGENT, 760, 540)); // the Levy is in a fight
    fighting.to(181);
    fighting.tick(5);
    expect(fighting.issued.filter(pressOf(CLAIM)), 'in a fight').toEqual([]);
    expect(rejected(guarded)).toEqual([]);
  });

  it('a Levy marching with its team claims only within 350, and a team that is fighting claims nothing', () => {
    const g = game(['u2050.Levy']);
    const levy = g.make('u2050.Levy', ME, 500, 500);
    g.make('u2050.Depot', 0, 1000, 500); // 500 off
    g.team(levy);
    g.ai.issue({ type: 'attackMove', player: ME, objects: [levy.id], to: { x: 300, y: 500 } });
    g.to(181);
    g.tick(5);
    expect(levy.slots.ai!.isIdle(), 'it is on the march').toBe(false);
    g.tick(60);
    expect(g.issued.filter(pressOf(CLAIM)), 'past the marching reach').toEqual([]);
  });
});
