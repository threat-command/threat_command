// The Caravan missions (aiplayer/doctrine/caravan.ts, FI-6c-AI R9a; docs/components/pack-unpack.md). Fixed layouts on the real 2050 rules, with the real Fray AI (player 3) driven one tick at a time as
// the controller drives it. A Cache with no stocked pile near it packs, drives to a stocked one and unpacks; an Ark far from its base unpacks into a forward Camp. The control layout of each stays quiet.
import { describe, expect, it } from 'vitest';
import type { AiEventInput, Command, ControllerCtx, ObjectId, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles, withDoctrine } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { AiPlayer } from '../../src/aiplayer';
import { CARAVAN_TICKS } from '../../src/aiplayer/doctrine/caravan';
import { def, scriptedRng, teamDef } from './harness';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const FRAY = 3;
const KILN = 2;
const SIZE = 2400;
const CACHE_PACK = 'u2050.Ability_CachePack';
const ARK_UNPACK = 'u2050.Ability_ArkUnpack';

function game(noRushTicks?: number) {
  const w = u2050World(1, undefined, SIZE, noRushTicks);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(FRAY, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [teamDef('Squad', { units: [{ template: 'u2050.Partisan', min: 1, max: 1 }], maxInstances: 3 })] }), ['abilities']));
  const issued: Command[] = [];
  const emitted: AiEventInput[] = [];
  let events: SimEvent[] = [];
  const all: SimEvent[] = [];
  const rng = scriptedRng();
  let draws = 0;
  const counted = new Proxy(rng, { get: (t, k, r) => { if (k === 'int' || k === 'real' || k === 'next32') draws++; return Reflect.get(t, k, r); } });
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng: counted, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: (e) => { emitted.push(e); }, events });
  ai.ctx = ctx();
  ai.w = view;
  const fray = w.world.players[FRAY];
  if (fray === undefined) throw new Error('no Fray player');
  fray.type = 'computer';
  const g = {
    ...w, ai, issued, emitted, all,
    draws: (): number => draws,
    tick(n = 1): void {
      for (let i = 0; i < n; i++) {
        events = w.run(1);
        all.push(...events);
        ai.update(ctx());
      }
    },
    until(done: () => boolean, max: number): boolean {
      for (let i = 0; i < max; i++) {
        if (done()) return true;
        g.tick(1);
      }
      return done();
    },
    /** One active instance of the AI's team 0, with these units in it. */
    team(...units: { id: ObjectId }[]): void {
      const inst = ai.teams.createInstance(0, true);
      for (const u of units) ai.teams.join(inst, u.id);
    },
    mine: (template: string): SimObject[] => w.world.objects().filter((o) => o.owner === FRAY && o.template.id === template),
    rule: (name: string) => emitted.filter((e) => e.type === 'aiRule' && e.rule === name),
    missions: () => ai.doctrine.abilities.openMissions(),
  };
  return g;
}
type G = ReturnType<typeof game>;

const press = (power: string) => (c: Command): boolean => c.type === 'specialPower' && c.power === power;
const rejected = (g: G): SimEvent[] => g.all.filter((e) => e.type === 'commandRejected');
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** A Fray base (Hideout, Chop Shop), a Cache of ours at (500, 1200) beside an emptied pile (520, 1260), and a stocked pile `far` east. */
function cacheLayout(pileEast = 1300, stockNear = 0, noRushTicks?: number) {
  const g = game(noRushTicks);
  g.make('u2050.Hideout', FRAY, 300, 1200);
  const cache = g.make('u2050.Cache', FRAY, 500, 1200);
  const near = g.make('u2050.SupplyDock', 0, 520, 1330);
  near.slots.dock?.setBoxes?.(stockNear);
  const east = g.make('u2050.SupplyDock', 0, pileEast, 1200);
  east.slots.dock?.setBoxes?.(100);
  return { g, cache, near, east };
}

describe('Cache relocation: an emptied Cache packs, drives to a stocked pile and unpacks', () => {
  it('with no stocked pile within 500 it packs, goes 800 east to the stocked pile, unpacks there and takes a delivery', () => {
    const { g, cache, east } = cacheLayout();
    expect(g.until(() => g.issued.some(press(CACHE_PACK)), 120), 'the rule presses the Cache pack').toBe(true);
    expect(g.issued.find(press(CACHE_PACK))).toMatchObject({ objects: [cache.id], player: FRAY });
    g.tick(5);
    expect(g.missions().map((m) => m.pass), 'the Caravan is on a mission, so no team order reaches it').toEqual(['caravan']);
    expect(g.until(() => g.rule('cacheRelocate').length > 0, CARAVAN_TICKS + 700), 'the unpack emits cacheRelocate').toBe(true);
    const caches = g.mine('u2050.Cache');
    expect(caches, 'one Cache stands: the emptied one moved, a second was not built').toHaveLength(1);
    expect(dist(caches[0]!.pos, east.pos), 'it stands at the stocked pile').toBeLessThan(250);
    expect(dist(caches[0]!.pos, { x: 500, y: 1200 }), 'it moved about 800').toBeGreaterThan(600);
    expect(g.missions(), 'the mission is over').toEqual([]);
    expect(rejected(g)).toEqual([]);
    expect(g.mine('u2050.Caravan')).toEqual([]);
    // a Tinker of ours delivers to the relocated Cache
    const tinker = g.make('u2050.Tinker', FRAY, 1250, 1250);
    g.tick(2);
    expect(g.until(() => g.all.some((e) => e.type === 'supplyDelivered' && e.center === caches[0]!.id), 1800), 'a delivery lands at the new Cache').toBe(true);
    expect(tinker.owner).toBe(FRAY);
  });

  it('control: a stocked pile within 500 keeps the Cache where it is, and nothing is drawn from the random stream', () => {
    const { g } = cacheLayout(1300, 80);
    g.tick(5); // the economy's own one-off draw (upgrades) is not the pass's
    const before = g.draws();
    g.tick(CARAVAN_TICKS / 2);
    expect(g.issued.some(press(CACHE_PACK))).toBe(false);
    expect(g.mine('u2050.Cache')).toHaveLength(1);
    expect(g.rule('cacheRelocate')).toEqual([]);
    expect(g.draws(), 'a pass with nothing to decide leaves the controller stream alone').toBe(before);
  });

  it('FI-6c-AI G: a Cache whose move the No-rush window would hold does not pack; it packs once the window is over', () => {
    const { g } = cacheLayout(1300, 0, 700);
    expect(g.ai.noRush.active(), 'the window is open').toBe(true);
    g.tick(400);
    expect(g.issued.some(press(CACHE_PACK)), 'no pack is pressed inside the window: the move would be held and the Cache would sit packed').toBe(false);
    expect(g.until(() => g.issued.some(press(CACHE_PACK)), 400), 'after the window the Cache packs for its move').toBe(true);
  });

  it('control: the only stocked pile has an enemy structure within 600 of it, so the Cache stays', () => {
    const { g, east } = cacheLayout();
    g.make('u2050.Blockhouse', KILN, east.pos.x + 400, east.pos.y);
    g.tick(300);
    expect(g.issued.some(press(CACHE_PACK))).toBe(false);
  });

  it('control: a supply centre of ours already stands within 500 of the stocked pile, so the Cache stays', () => {
    const { g, east } = cacheLayout();
    g.make('u2050.Cache', FRAY, east.pos.x + 300, east.pos.y);
    g.tick(300);
    expect(g.issued.some(press(CACHE_PACK))).toBe(false);
  });

  it('never packs while a harvester is on its way to dock at it: packs once the delivery is made', () => {
    const { g, cache } = cacheLayout();
    const tinker = g.make('u2050.Tinker', FRAY, 560, 1200);
    const truck = tinker.slots.supplyTruck!;
    truck.setBoxes(truck.maxBoxes());
    truck.preferredDock = cache.id;
    truck.setForceWantingState(true);
    expect(g.until(() => truck.isCurrentlyFerryingSupplies(), 30), 'the harvester is heading for the Cache').toBe(true);
    const delivered = (): boolean => g.all.some((e) => e.type === 'supplyDelivered' && e.center === cache.id);
    expect(g.until(delivered, 600), 'it delivers').toBe(true);
    expect(g.issued.some(press(CACHE_PACK)), 'the Cache did not pack while it was docking').toBe(false);
    expect(g.until(() => g.issued.some(press(CACHE_PACK)), 400), 'after the delivery the rule packs it').toBe(true);
  });
});

/** The Fray base far west; an Ark `ark` in an attack team ordered to `to`. */
function arkLayout(arkAt = { x: 1500, y: 1200 }, to = { x: 2200, y: 1200 }) {
  const g = game();
  g.make('u2050.Hideout', FRAY, 300, 1200);
  g.make('u2050.ChopShop', FRAY, 300, 1400);
  const ark = g.make('u2050.Ark', FRAY, arkAt.x, arkAt.y);
  g.team(ark);
  g.ai.issue({ type: 'attackMove', player: FRAY, objects: [ark.id], to });
  return { g, ark, to };
}

describe('Ark forward Camp: an Ark in an attacking team unpacks far from its base', () => {
  it('1800 from the base, within 900 of the target and with no armed enemy near, it unpacks into a Camp that can train a Partisan', () => {
    const { g, ark } = arkLayout();
    g.tick(1);
    expect(g.ai.econ.findFactory('u2050.Partisan', true), 'before the unpack nothing in the base trains a Partisan').toBeNull();
    expect(g.until(() => g.issued.some(press(ARK_UNPACK)), 120), 'the rule presses the Ark unpack').toBe(true);
    expect(g.issued.find(press(ARK_UNPACK))).toMatchObject({ objects: [ark.id] });
    expect(g.until(() => g.rule('forwardCamp').length > 0, 600), 'forwardCamp is emitted').toBe(true);
    const camps = g.mine('u2050.Camp');
    expect(camps).toHaveLength(1);
    expect(dist(camps[0]!.pos, { x: 1500, y: 1200 })).toBeLessThan(120);
    expect(g.mine('u2050.Ark')).toEqual([]);
    expect(rejected(g)).toEqual([]);
    g.tick(2);
    expect(g.ai.econ.findFactory('u2050.Partisan', true)?.id, 'the AI\'s own production path (findFactory) now picks the Camp for a Partisan').toBe(camps[0]!.id);
    expect(g.ai.econ.findFactory('u2050.Partisan', true)?.id).not.toBe(ark.id);
    // the AI never packs a forward Camp back
    g.tick(1200);
    expect(g.issued.some(press('u2050.Ability_CampPack'))).toBe(false);
    expect(g.mine('u2050.Camp')).toHaveLength(1);
  });

  it('an Ark with riders aboard is an assault: it keeps them and stays an Ark where an empty one would unpack', () => {
    const g = game();
    g.make('u2050.Hideout', FRAY, 300, 1200);
    g.make('u2050.ChopShop', FRAY, 300, 1400);
    const ark = g.make('u2050.Ark', FRAY, 1500, 1200);
    const riders = [0, 1, 2].map((i) => g.make('u2050.Partisan', FRAY, 1460, 1180 + i * 20));
    g.ai.issue({ type: 'enter', player: FRAY, objects: riders.map((r) => r.id), target: ark.id });
    for (let i = 0; i < 600 && ark.slots.contain!.used() < 3; i++) g.run(1); // board before the AI looks, so it never sees an empty Ark
    expect(ark.slots.contain!.used()).toBe(3);
    g.team(ark);
    g.ai.issue({ type: 'attackMove', player: FRAY, objects: [ark.id], to: { x: 2200, y: 1200 } });
    g.tick(150);
    expect(g.issued.some(press(ARK_UNPACK))).toBe(false);
    expect(g.mine('u2050.Ark')).toHaveLength(1);
    expect(ark.slots.contain!.used()).toBe(3);
  });

  it('FI-6c-AI G: an idle Ark with no team order left, beside an enemy structure 1400 from the base, unpacks into a Camp; the same Ark beside nothing does not', () => {
    const idle = (withFoe: boolean) => {
      const g = game();
      g.make('u2050.Hideout', FRAY, 100, 1200);
      g.make('u2050.ChopShop', FRAY, 100, 1400);
      const ark = g.make('u2050.Ark', FRAY, 1500, 1200); // no team: nothing orders it
      if (withFoe) g.make('u2050.CommandHub', KILN, 1700, 1200);
      return { g, ark };
    };
    const { g, ark } = idle(true);
    expect(g.until(() => g.issued.some(press(ARK_UNPACK)), 120), 'the rule presses the Ark unpack').toBe(true);
    expect(g.issued.find(press(ARK_UNPACK))).toMatchObject({ objects: [ark.id] });
    expect(g.until(() => g.rule('forwardCamp').length > 0, 600), 'forwardCamp is emitted').toBe(true);
    expect(g.mine('u2050.Camp')).toHaveLength(1);
    const none = idle(false);
    none.g.tick(300);
    expect(none.g.issued.some(press(ARK_UNPACK))).toBe(false);
  });

  it('ai-roster D2: a team ordered to a point near its own base (the map centre of a small map) still unpacks its Ark within 900 of an enemy structure; the same Ark with no enemy structure near does not', () => {
    const marching = (withFoe: boolean) => {
      const m = arkLayout({ x: 1500, y: 1200 }, { x: 1000, y: 1200 }); // the order's point is 700 from the Hideout: no forward place
      if (withFoe) m.g.make('u2050.CommandHub', KILN, 2200, 1200); // 700 from the Ark, 1900 from the base
      return m;
    };
    const { g, ark } = marching(true);
    expect(g.until(() => g.issued.some(press(ARK_UNPACK)), 120), 'the rule presses the Ark unpack').toBe(true);
    expect(g.issued.find(press(ARK_UNPACK))).toMatchObject({ objects: [ark.id] });
    const none = marching(false);
    none.g.tick(300);
    expect(none.g.issued.some(press(ARK_UNPACK))).toBe(false);
  });

  it('control: an Ark under fire (an armed enemy within 300) does not unpack', () => {
    const { g } = arkLayout();
    const foe = g.make('u2050.Ram', KILN, 1700, 1200);
    foe.slots.body!.maxHealth = 100000;
    foe.slots.body!.health = 100000;
    g.tick(300);
    expect(g.issued.some(press(ARK_UNPACK))).toBe(false);
  });

  it('control: an Ark more than 900 from its target, or with the target within 800 of own production, does not unpack', () => {
    const far = arkLayout({ x: 700, y: 1200 }, { x: 2200, y: 1200 });
    far.g.tick(90);
    expect(far.g.issued.some(press(ARK_UNPACK))).toBe(false);
    const home = arkLayout({ x: 600, y: 1200 }, { x: 1000, y: 1200 }); // the target is 700 from the Hideout
    home.g.tick(300);
    expect(home.g.issued.some(press(ARK_UNPACK))).toBe(false);
  });
});

describe('Caravan missions are bounded and saved', () => {
  it('a mission whose time is up unpacks at the nearest legal spot of where its Caravan stands', () => {
    const { g, east } = cacheLayout();
    expect(g.until(() => g.mine('u2050.Caravan').length > 0, 600), 'the Cache packed').toBe(true);
    g.tick(90); // on the road: about 100 from the old place
    const pass = g.ai.doctrine.abilities.passes.find((p) => p.name === 'caravan') as unknown as { missions_: { start: number }[] };
    expect(pass.missions_).toHaveLength(1);
    const where = { ...g.mine('u2050.Caravan')[0]!.pos };
    pass.missions_[0]!.start -= CARAVAN_TICKS; // the mission has now run its 100 s
    expect(g.until(() => g.rule('cacheRelocate').length > 0, 900), 'it unpacks without arriving').toBe(true);
    const c = g.mine('u2050.Cache');
    expect(c).toHaveLength(1);
    expect(dist(c[0]!.pos, east.pos), 'not at the pile').toBeGreaterThan(300);
    expect(dist(c[0]!.pos, where), 'near where the Caravan stood').toBeLessThan(150);
    expect(g.missions()).toEqual([]);
  });

  it('a mission given up before the unpack sends its unit back to its team\'s order', () => {
    const { g, ark } = arkLayout();
    const pass = g.ai.doctrine.abilities.passes.find((p) => p.name === 'caravan') as unknown as { missions_: { start: number }[] };
    expect(g.until(() => pass.missions_.length === 1, 120), 'the Ark has a mission').toBe(true);
    const mark = g.issued.length;
    pass.missions_[0]!.start -= 1_000_000; // far past its time and grace: the mission is given up
    g.tick(3);
    expect(g.missions()).toEqual([]);
    expect(g.issued.slice(mark).some((c) => c.type === 'attackMove' && c.objects[0] === ark.id), 'the Ark is sent back to its attack-move').toBe(true);
  });

  it('a checkpoint taken while packed restores to the same hashes, tick for tick and state for state', () => {
    const r = conform();
    expect(r.atTick).toBeGreaterThan(0);
    expect(r.failure).toBeNull();
  }, 300_000); // 2026-12-13: runs two worlds tick for tick, 63 s on a loaded host against the 60 s default (it passes alone)

  it('a checkpoint that leaves the missions out fails (the missions really are saved)', () => {
    let failure: string | null;
    try {
      failure = conform('missions_').failure;
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure).not.toBeNull();
    expect(failure).not.toContain('never'); // it failed as a save, not because the setup was wrong
  });
});

/** The same Cache layout with the real controller registered in the world (so the checkpoint holds the AI). */
function build(): World {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(SIZE, SIZE, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(FRAY, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const fray = world.players[FRAY];
  if (fray === undefined) throw new Error('no Fray player');
  fray.type = 'computer';
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  make('u2050.Hideout', FRAY, 300, 1200);
  make('u2050.Cache', FRAY, 500, 1200);
  make('u2050.SupplyDock', 0, 520, 1330).slots.dock?.setBoxes?.(0);
  make('u2050.SupplyDock', 0, 1300, 1200).slots.dock?.setBoxes?.(100);
  return world;
}

/** Runs to the first tick a Caravan of ours exists (packed, on its mission), checkpoints (leaving `omit` out), restores a twin, runs both on 600 ticks, and returns what differed. */
function conform(omit?: 'missions_'): { atTick: number; failure: string | null } {
  const a = build();
  let atTick = -1;
  for (let i = 0; i < 1500 && atTick < 0; i++) {
    a.step();
    if (a.objects().some((o) => o.template.id === 'u2050.Caravan')) atTick = a.tick;
  }
  if (atTick < 0) throw new Error('the Cache never packed');
  for (let i = 0; i < 60; i++) a.step();
  const cp = a.checkpoint(omit === undefined ? {} : { omit: { field: omit, match: (v: object) => v.constructor.name === 'CaravanPass' && omit in v } });
  const t = build();
  t.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
  const hex = (n: number): string => (n >>> 0).toString(16);
  if (hex(a.hash()) !== hex(t.hash())) return { atTick, failure: `world hash after the restore: ${hex(t.hash())} vs ${hex(a.hash())}` };
  if (hex(a.controllersHash()) !== hex(t.controllersHash())) return { atTick, failure: `controllers hash after the restore: ${hex(t.controllersHash())} vs ${hex(a.controllersHash())}` };
  for (let i = 0; i < 600; i++) {
    a.step();
    t.step();
    if (hex(a.hash()) !== hex(t.hash())) return { atTick, failure: `world hash ${i + 1} ticks on` };
    if (hex(a.controllersHash()) !== hex(t.controllersHash())) return { atTick, failure: `controllers hash ${i + 1} ticks on` };
  }
  const ca = a.checkpoint();
  const cb = t.checkpoint();
  const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
  return { atTick, failure: d === null ? null : `${d.path}: ${d.a} vs ${d.b}` };
}
