// FI-6 bounds: a 2050 builder held up by its own idle units, and one with no ground route at all. Fixed layouts on the real 2050 rules, so the rare event has a test that is not a
// roll of the dice in a real match (a Null Directive Blackout paid for at 4:10 stood at 0% for three minutes behind its own idle units; the cause is in docs/decisions.md).
//
// (i)  A Mason in a walled corner whose one way out is a gap of eleven cells between Depots, held by four of its own units standing in a row across it (25 units apart, so no Mason passes
//      between them). The units are idle Spindles in one test and Mites holding a guard-area post in the other (the case of the real game: the pathfinder's request to step aside was dropped
//      for a unit that was not in the idle state). The Mason is ordered to build a Foundry outside (the site is straight through the gap). It must get through, and finish.
// (ii) The same Mason with the gap closed by a structure after the AI placed the Foundry: there is no ground route to the site at all. The AI's planner sets it down at the structure's
//      edge (two passes in a row with no route), and it finishes.
// (iii) The same pocket with a route open but four own Wardens across the gap firing on an enemy Depot (an attack order: they do not step aside). The Mason stands still short of the site;
//      after five planner passes without a step the AI carries it to the Foundry's edge, and it finishes. (Seed 2 v Kiln in aiArgent: a Mason wedged 62 short of a Relay Pylon by an own Vigil for 9 minutes.)
import { describe, expect, it } from 'vitest';
import type { SkirmishAiDef } from '../../src';
import { hasStatus } from '../../src';
import { guardAreaBehaviour } from '../../src/ai/states/guardArea';
import { placeObject } from '../../src/ocl/runtime';
import { u2050World } from '../fixtures/u2050';
import { act, cond, cmpOf, script } from './harness';
import { ARGENT, KILN, game } from './tapGame';

const FOUNDRY = 'u2050.Foundry';

/** Depots along x=300 (y 0 to 152 and 262 to 338) and y=300 (x 0 to 304): a corner pocket, open only through the gap at x=300, y 152 to 262. */
const pocket = (make: (template: string, x: number, y: number) => unknown): void => {
  for (const y of [38, 114, 300]) make('u2050.Depot', 300, y);
  for (const x of [38, 114, 190, 266]) make('u2050.Depot', x, 300);
};

type Kind = 'idle' | 'guard';
const SETTLE_TICKS = 2400;

/** The Mason at (100, 210) orders a Foundry at (520, 210) with four own units across the gap; returns whether the Foundry stands finished. */
function boxedBuilder(kind: Kind): { foundryDone: boolean; masonX: number; stood: number } {
  const w = u2050World(1, undefined, 1200);
  pocket((t, x, y) => w.make(t, 1, x, y));
  const mason = w.make('u2050.Mason', 1, 100, 210);
  w.make('u2050.Warden', 1, 520, 330); // its sight lights the site (a build order is refused on shroud)
  w.make('u2050.MusterPoint', 1, 900, 900); // the Foundry needs the Muster Point (FI-7 F0; it needed the Depot before)
  const row = [160, 185, 210, 235].map((y) => w.make(kind === 'idle' ? 'u2050.Spindle' : 'u2050.Mite', 1, 300, y));
  if (kind === 'guard') {
    for (const b of row) {
      const poly = [{ x: b.pos.x - 20, y: b.pos.y - 10 }, { x: b.pos.x + 20, y: b.pos.y - 10 }, { x: b.pos.x + 20, y: b.pos.y + 10 }, { x: b.pos.x - 20, y: b.pos.y + 10 }];
      b.slots.ai!.run(guardAreaBehaviour(poly), 'ai');
    }
  }
  w.world.enqueue({ type: 'build', player: 1, objects: [mason.id], template: FOUNDRY, pos: { x: 520, y: 210 }, yaw: 0 }, 'ai');
  let stood = 0;
  const foundry = (): boolean => [...w.world.objects()].some((o) => o.template.id === FOUNDRY && !hasStatus(o.status, 'underConstruction') && !hasStatus(o.status, 'destroyed'));
  for (let t = 0; t < SETTLE_TICKS && !foundry(); t++) {
    w.run(1);
    stood = t;
  }
  return { foundryDone: foundry(), masonX: mason.pos.x, stood };
}

describe('(i) a builder boxed in at a gap by its own units gets through and finishes (FI-6)', () => {
  it('four idle Spindles across the gap step aside to cells off the Mason\'s route, and the Foundry is finished', () => {
    const r = boxedBuilder('idle');
    expect(r.foundryDone).toBe(true);
    expect(r.masonX).toBeGreaterThan(300); // it came through the gap
  });

  it('four Mites holding a guard-area post across the gap yield too, and the Foundry is finished', () => {
    const r = boxedBuilder('guard');
    expect(r.foundryDone).toBe(true);
    expect(r.masonX).toBeGreaterThan(300);
  });
});

const OPS = 'u2050.OpsCenter';
const SITE = { x: 1200, y: 1200 };
const OPS_PLAN: Partial<SkirmishAiDef> = {
  buildList: [{ template: OPS, pos: SITE, angleDeg: 0, rebuilds: 0, initiallyBuilt: false, automatic: false }],
  scripts: [script('Build Ops Center', { when: [[cond('hasObjectCount', OPS, cmpOf('lt'), 1)]], then: [act('buildBuilding', OPS)] })],
};

describe('Argent waits on an occupied Ops Center footprint', () => {
  function setup(blocker: string) {
    const g = game(ARGENT, OPS_PLAN);
    g.make('u2050.Foundry', ARGENT, 1200, 1700);
    g.make('u2050.FusionPlant', ARGENT, 1500, 1500);
    const mason = g.make('u2050.Mason', ARGENT, 1300, 1400);
    const foe = g.make(blocker, 3, SITE.x, SITE.y);
    const builder = g.ai.w.get(mason.id)!;
    const plan = g.ai.tpl(OPS)!;
    const q = g.ai.w.queries;
    const overlap = () => q.isLegalToBuild(builder, OPS, SITE, 0, ['noEnemyOverlap']);
    const buildAt = () => {
      const cmd = g.issued.find((c) => c.type === 'build' && c.template === OPS);
      return cmd?.type === 'build' ? cmd.pos : undefined;
    };
    const finished = () => g.world.objects().find((o) => o.template.id === OPS && !hasStatus(o.status, 'underConstruction'));
    const clear = () => placeObject(g.world, foe, 2000, 2000, 0);
    const reblock = () => placeObject(g.world, foe, SITE.x, SITE.y, 0);
    expect(overlap()).toBe('objectsInTheWay');
    return { g, foe, builder, plan, q, overlap, buildAt, finished, clear, reblock };
  }

  it('builds on the original footprint after a temporary blocker leaves', () => {
    const { g, overlap, buildAt, finished, clear } = setup('u2050.Caravan');
    g.tick(600);
    expect(buildAt()).toBeUndefined();
    clear();
    expect(overlap()).toBe('ok');
    expect(g.until(() => buildAt() !== undefined, 120)).toBe(true);
    expect(buildAt()).toEqual(SITE);
    expect(g.until(() => finished() !== undefined, 1200)).toBe(true);
  });

  it('starts a fresh wait after one clear tick between planner passes', () => {
    const { g, overlap, buildAt, clear, reblock } = setup('u2050.Tinker');
    g.tick(600);
    expect(buildAt()).toBeUndefined();
    expect(g.ai.base.buildDelay).toBeGreaterThan(1); // the next tick observes the clear site without running the planner
    clear();
    expect(overlap()).toBe('ok');
    g.tick(1);
    reblock();
    expect(overlap()).toBe('objectsInTheWay');
    g.tick(900);
    expect(buildAt()).toBeUndefined(); // past the first wait's deadline, but not past the second
    expect(g.until(() => buildAt() !== undefined, 120)).toBe(true);
    expect(buildAt()).not.toEqual(SITE);
  });

  it.each(['u2050.Tinker', 'u2050.Caravan'])('re-sites only after 30 seconds of refusal by %s, at a safe legal spot', (blocker) => {
    const { g, foe, builder, plan, q, overlap, buildAt, finished } = setup(blocker);
    g.tick(900);
    expect(buildAt()).toBeUndefined();
    expect(g.until(() => buildAt() !== undefined, 120)).toBe(true);
    const alternate = buildAt()!;
    expect(alternate).not.toEqual(SITE);
    expect(foe.pos).toMatchObject(SITE);
    expect(overlap()).toBe('objectsInTheWay');
    if (blocker === 'u2050.Caravan') expect(g.ai.base.isLocationSafe(SITE, plan)).toBe(false);
    expect(g.ai.base.isLocationSafe(alternate, plan)).toBe(true);
    expect(q.isLegalToBuild(builder, OPS, alternate, 0, ['clearPath', 'terrain', 'noOverlap'])).toBe('ok');
    expect(g.until(() => finished() !== undefined, 1200)).toBe(true);
    expect(finished()!.pos).toMatchObject(alternate);
    expect(g.all.filter((e) => e.type === 'commandRejected' && e.commandType === 'build')).toEqual([]);
  });
});

const FOUNDRY_PLAN: Partial<SkirmishAiDef> = {
  buildList: [
    { template: 'u2050.CommandHub', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
    { template: FOUNDRY, pos: { x: 0, y: 130 }, angleDeg: 270, rebuilds: 0, initiallyBuilt: false, automatic: false },
  ],
  scripts: [script('Build Foundry', { when: [[cond('hasObjectCount', FOUNDRY, cmpOf('lt'), 1)]], then: [act('buildBuilding', FOUNDRY)] })],
};

describe('(ii) a builder with no ground route to its structure is set down at its edge and finishes (FI-6)', () => {
  /** The pocket is open when the AI places the Foundry (a lost one, rebuilt); the gap is closed by a Depot the moment the build order is out. */
  function sealed() {
    const g = game(ARGENT, FOUNDRY_PLAN);
    g.make('u2050.CommandHub', ARGENT, 1200, 1200);
    g.make('u2050.Depot', ARGENT, 1000, 1200);
    g.make('u2050.MusterPoint', ARGENT, 1400, 1200);
    g.make('u2050.FusionPlant', ARGENT, 1200, 1000);
    pocket((t, x, y) => g.make(t, ARGENT, x, y));
    const mason = g.make('u2050.Mason', ARGENT, 100, 210);
    const lost = g.make(FOUNDRY, ARGENT, 1200, 1330);
    g.world.players[ARGENT]!.money = 400;
    g.tick(5);
    lost.slots.body?.kill();
    let sealedAt = -1;
    const done = (): boolean => [...g.world.objects()].some((o) => o.template.id === FOUNDRY && o.owner === ARGENT && !hasStatus(o.status, 'underConstruction') && (o.slots.body?.health ?? 0) > 0);
    for (let t = 0; t < 4500 && !done(); t++) {
      g.world.players[ARGENT]!.money += 1;
      g.tick(1);
      if (sealedAt < 0 && g.issued.some((c) => c.type === 'build' && c.template === FOUNDRY)) { g.make('u2050.Depot', ARGENT, 300, 190); g.make('u2050.FusionPlant', ARGENT, 300, 245); sealedAt = t; }
    }
    return { g, mason, sealedAt, done: done() };
  }

  it('the Mason has no route once the gap is closed, is carried to the Foundry (one teleport), and the Foundry is finished', () => {
    const { g, mason, sealedAt, done } = sealed();
    expect(sealedAt).toBeGreaterThan(900); // the 900-tick rebuild delay came first
    expect(done).toBe(true);
    const carried = g.issued.filter((c) => c.type === 'ai.teleport' && c.objects.includes(mason.id));
    expect(carried.length).toBe(1);
    expect(mason.pos.x).toBeGreaterThan(900); // it ended outside the pocket
  });
});

describe('(iv) a builder at work is not carried, however far from the structure it stands', () => {
  it('a Mason building from 150 away is left where it is through more planner passes than a wedge takes, and the Foundry is finished', () => {
    const g = game(ARGENT, FOUNDRY_PLAN);
    for (const [t, x, y] of [['u2050.CommandHub', 1200, 1200], ['u2050.Depot', 1000, 1200], ['u2050.MusterPoint', 1400, 1200], ['u2050.FusionPlant', 1200, 1000]] as const) g.make(t, ARGENT, x, y);
    const mason = g.make('u2050.Mason', ARGENT, 1300, 1300);
    const lost = g.make(FOUNDRY, ARGENT, 1200, 1330);
    g.world.players[ARGENT]!.money = 20000;
    g.tick(5);
    lost.slots.body?.kill();
    const site = () => [...g.world.objects()].find((o) => o.template.id === FOUNDRY && o.id !== lost.id);
    expect(g.until(() => site() !== undefined && mason.slots.dozer!.atWork(site()!.id), 2400)).toBe(true);
    const foundry = site()!;
    placeObject(g.world, mason, foundry.pos.x - 150, foundry.pos.y, 0); // as a work position pushed out by neighbouring buildings
    const stood = { x: mason.pos.x, y: mason.pos.y };
    g.tick(450); // seven planner passes; five without a step carried it before
    expect(hasStatus(foundry.status, 'underConstruction')).toBe(true);
    expect(g.issued.filter((c) => c.type === 'ai.teleport')).toEqual([]);
    expect(mason.pos).toMatchObject(stood);
    expect(g.until(() => !hasStatus(foundry.status, 'underConstruction'), 2400)).toBe(true);
  });
});

describe('(iii) a builder wedged short of its structure by its own units that will not move is carried to it (FI-6)', () => {
  it('four Wardens firing across the gap hold the Mason in the pocket; after five still planner passes it is carried (one teleport) and the Foundry is finished', () => {
    const g = game(ARGENT, FOUNDRY_PLAN);
    g.make('u2050.CommandHub', ARGENT, 1200, 1200);
    g.make('u2050.Depot', ARGENT, 1000, 1200);
    g.make('u2050.MusterPoint', ARGENT, 1400, 1200);
    g.make('u2050.FusionPlant', ARGENT, 1200, 1000);
    pocket((t, x, y) => g.make(t, ARGENT, x, y));
    const mason = g.make('u2050.Mason', ARGENT, 100, 210);
    const lost = g.make(FOUNDRY, ARGENT, 1200, 1330);
    g.world.players[ARGENT]!.money = 400;
    g.tick(5);
    lost.slots.body?.kill();
    const target = g.make('u2050.Depot', KILN, 380, 200);
    const row = [160, 185, 210, 235].map((y) => g.make('u2050.Warden', ARGENT, 300, y));
    for (const w of row) g.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [w.id], target: target.id }, 'ai');
    const done = (): boolean => [...g.world.objects()].some((o) => o.template.id === FOUNDRY && o.owner === ARGENT && !hasStatus(o.status, 'underConstruction') && (o.slots.body?.health ?? 0) > 0);
    let carriedAt = -1;
    for (let t = 0; t < 4500 && !done(); t++) {
      g.world.players[ARGENT]!.money += 1;
      g.tick(1);
      if (carriedAt < 0 && g.issued.some((c) => c.type === 'ai.teleport' && c.objects.includes(mason.id))) carriedAt = t;
    }
    expect(g.issued.filter((c) => c.type === 'ai.teleport' && c.objects.includes(mason.id)).length).toBe(1);
    expect(done()).toBe(true);
    expect(mason.pos.x).toBeGreaterThan(900);
  });
});
