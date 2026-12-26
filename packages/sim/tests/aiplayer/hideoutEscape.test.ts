// The Hideout escape (aiplayer/doctrine/caravan.ts, FI-6c-AI R9b; docs/plans/fi-6c-ai.md section 3). Fixed layouts on the real 2050 rules, with the real Fray AI (player 3) driven one tick
// at a time as the controller drives it. A Hideout below 70% health with 2000 of enemy value within 600 packs, drives 800 to the own structure with the least enemy value near it (or 800
// straight away from the threat), unpacks there, keeps its hack power's remaining time, and does not pack again for 180 seconds.
import { describe, expect, it } from 'vitest';
import type { AiEventInput, Command, ControllerCtx, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles, withDoctrine } from '../../src';
import { diffGraphs } from '../../src/persist/diff';
import { AiPlayer } from '../../src/aiplayer';
import { CARAVAN_TICKS } from '../../src/aiplayer/doctrine/caravan';
import { def, scriptedRng } from './harness';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const FRAY = 3;
const KILN = 2;
const SIZE = 2400;
const HIDEOUT_PACK = 'u2050.Ability_HideoutPack';
const STREET_HACK = 'u2050.Power_StreetHack';
const HQ = { x: 1000, y: 1200 };
const MAX_HEALTH = 10000;

function game() {
  const w = u2050World(1, undefined, SIZE);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(FRAY, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray' }), ['abilities']));
  const issued: Command[] = [];
  const emitted: AiEventInput[] = [];
  let events: SimEvent[] = [];
  const all: SimEvent[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: (e) => { emitted.push(e); }, events });
  ai.ctx = ctx();
  ai.w = view;
  const fray = w.world.players[FRAY];
  if (fray === undefined) throw new Error('no Fray player');
  fray.type = 'computer';
  return {
    ...w, ai, issued, emitted, all,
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
        this.tick(1);
      }
      return done();
    },
    mine: (template: string): SimObject[] => w.world.objects().filter((o) => o.owner === FRAY && o.template.id === template),
    rule: (name: string) => emitted.filter((e) => e.type === 'aiRule' && e.rule === name),
    missions: () => ai.doctrine.abilities.openMissions(),
  };
}
type G = ReturnType<typeof game>;

const press = (power: string) => (c: Command): boolean => c.type === 'specialPower' && c.power === power;
const rejected = (g: G): SimEvent[] => g.all.filter((e) => e.type === 'commandRejected');
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** The Hideout at HQ, hurt to `share` of its health. Three Kiln Rams and a Levy 350 east of it (2070 of enemy value within 600). `own`: a Cache 850 west (the safe one), and a decoy Camp 800 north
 *  with a Kiln Ram beside it (value 630, so the Cache is the least). A Kiln Command Hub far off keeps Kiln in the game. */
function siegeLayout(share = 0.3, own = true) {
  const g = game();
  const hq = g.make('u2050.Hideout', FRAY, HQ.x, HQ.y);
  const body = hq.slots.body!;
  body.maxHealth = MAX_HEALTH;
  body.health = MAX_HEALTH * share;
  for (const y of [1150, 1200, 1250]) g.make('u2050.Ram', KILN, 1350, y);
  g.make('u2050.Levy', KILN, 1350 + 30, 1200); // 3 Rams are 1,890 since Kiln costs 10% less: 2,070 with the Levy
  g.make('u2050.CommandHub', KILN, 2200, 300);
  let cache: SimObject | undefined;
  if (own) {
    cache = g.make('u2050.Cache', FRAY, 150, 1200);
    g.make('u2050.Camp', FRAY, 1000, 400);
    g.make('u2050.Ram', KILN, 1000, 500);
  }
  return { g, hq, cache };
}

/** The Street Hack slot of a structure, set to be ready 4000 ticks from now (it has time to hold). */
function setHackSlot(g: G, o: SimObject) {
  const s = g.world.powers.slotsOf(o).find((x) => x.def.id === STREET_HACK);
  if (s === undefined) throw new Error('the Hideout has no Street Hack slot');
  if (s.locked) s.unlock(false);
  s.setReadyTick(g.world.tick + 4000);
  return s;
}

describe('Hideout escape: a hurt HQ under siege packs and moves to the safest own structure', () => {
  it('at 30% under siege it packs, drives 800 to the own structure with the least enemy value, unpacks there, and its hack power keeps the time it had', () => {
    const { g, hq, cache } = siegeLayout();
    const slot = setHackSlot(g, hq);
    expect(g.until(() => g.issued.some(press(HIDEOUT_PACK)), 120), 'the rule presses the Hideout pack').toBe(true);
    expect(g.issued.find(press(HIDEOUT_PACK))).toMatchObject({ objects: [hq.id], player: FRAY });
    expect(g.until(() => g.mine('u2050.Caravan').length > 0, 400), 'the Hideout is packed into a Caravan').toBe(true);
    const held = Math.ceil(slot.readyTick() - g.world.tick); // the time it holds while packed
    expect(held, 'the hack power still has time to run when it packs').toBeGreaterThan(3000);
    expect(g.missions().map((m) => m.pass), 'the Caravan is on a mission, so no team order reaches it').toEqual(['caravan']);
    expect(g.until(() => g.rule('hideoutEscape').length > 0, CARAVAN_TICKS + 700), 'the unpack emits hideoutEscape').toBe(true);
    const hqs = g.mine('u2050.Hideout');
    expect(hqs, 'one Hideout stands: the Caravan unpacked back into it').toHaveLength(1);
    const nhq = hqs[0]!;
    expect(dist(nhq.pos, cache!.pos), 'it stands beside the own Cache, the least enemy value of the own structures 800 away').toBeLessThan(150);
    expect(dist(nhq.pos, HQ), 'it moved about 800').toBeGreaterThan(700);
    expect(nhq.slots.body!.health / nhq.slots.body!.maxHealth, 'it keeps its health share').toBeCloseTo(0.3, 2);
    expect(g.mine('u2050.Caravan')).toEqual([]);
    expect(g.missions(), 'the mission is over').toEqual([]);
    expect(rejected(g)).toEqual([]);
    const after = readHackSlot(g, nhq);
    expect(after.readyTick() - g.world.tick, 'the hack power has the time it held, not a fresh one').toBe(held);
  });

  it('at 60% health under siege it packs already: at 35% the pack (6 s) is not finished before the siege kills it (units fight back and re-pick targets)', () => {
    const { g } = siegeLayout(0.6);
    g.tick(300);
    expect(g.issued.some(press(HIDEOUT_PACK))).toBe(true);
  });

  it('at 80% health it stays: no pack is pressed', () => {
    const { g } = siegeLayout(0.8);
    g.tick(300);
    expect(g.issued.some(press(HIDEOUT_PACK))).toBe(false);
    expect(g.mine('u2050.Hideout')).toHaveLength(1);
  });

  it('with no own structure 800 away it goes 800 straight away from the threat, to the first legal spot', () => {
    const { g, hq } = siegeLayout(0.3, false);
    expect(g.until(() => g.rule('hideoutEscape').length > 0, CARAVAN_TICKS + 700), 'the escape completes').toBe(true);
    const nhq = g.mine('u2050.Hideout')[0]!;
    expect(nhq.pos.x, 'it went west, away from the Rams 350 east').toBeLessThan(HQ.x - 600);
    expect(dist(nhq.pos, hq.pos), 'about 800 away').toBeGreaterThan(650);
    expect(dist(nhq.pos, hq.pos)).toBeLessThan(950);
    expect(Math.abs(nhq.pos.y - HQ.y), 'straight away: no sideways drift').toBeLessThan(60);
    expect(rejected(g)).toEqual([]);
  });

  it('the side is not defeated while the HQ is packed (its Caravan keeps it in the game)', () => {
    const { g } = siegeLayout(0.3, false);
    expect(g.until(() => g.mine('u2050.Caravan').length > 0, 400), 'the Hideout is packed').toBe(true);
    for (let i = 0; i < CARAVAN_TICKS + 700 && g.mine('u2050.Caravan').length > 0; i++) {
      g.tick(1);
      expect(g.mine('u2050.Caravan').length + g.mine('u2050.Hideout').length, 'the Caravan stands on each tick until it unpacks').toBe(1);
      expect(g.all.filter((e) => e.type === 'playerDefeated' && e.player === FRAY), 'the side is not defeated').toEqual([]);
    }
    expect(g.mine('u2050.Caravan')).toEqual([]);
    expect(g.all.filter((e) => e.type === 'playerDefeated' && e.player === FRAY)).toEqual([]);
  });

  it('it does not pack a second time within 180 s of an escape, and does once that time has run out', () => {
    const { g } = siegeLayout();
    const presses: number[] = [];
    let seen = 0;
    // The Hideout regenerates (its body heals 32 a second), so the siege is held: it is kept at 30% on every tick, and only the lock can stop a second pack.
    const hold = (): void => {
      for (const h of g.world.objects()) if (h.owner === FRAY && h.template.id === 'u2050.Hideout' && h.slots.body !== undefined) h.slots.body.health = h.slots.body.maxHealth * 0.3;
    };
    const run = (n: number): void => {
      for (let i = 0; i < n; i++) {
        hold();
        g.tick(1);
        const now = g.issued.filter(press(HIDEOUT_PACK)).length;
        for (; seen < now; seen++) presses.push(g.world.tick);
      }
    };
    expect(g.until(() => g.issued.some(press(HIDEOUT_PACK)), 120), 'the first escape begins').toBe(true);
    run(1);
    expect(presses).toHaveLength(1);
    expect(g.until(() => g.rule('hideoutEscape').length > 0, CARAVAN_TICKS + 700), 'the first escape completes').toBe(true);
    // the siege is still on at the new place: three Rams 350 east of it
    const nhq = g.mine('u2050.Hideout')[0]!;
    for (const y of [nhq.pos.y - 50, nhq.pos.y, nhq.pos.y + 50]) g.make('u2050.Ram', KILN, nhq.pos.x + 350, y);
    g.make('u2050.Levy', KILN, nhq.pos.x + 350 + 30, nhq.pos.y); // 3 Rams are 1,890 since Kiln costs 10% less: 2,070 with the Levy
    const first = presses[0]!;
    // 180 seconds at 30 ticks a second, written out: the test does not read the constant it checks.
    const LOCK = 180 * 30;
    run(first + LOCK - 100 - g.world.tick);
    expect(presses, 'no second pack inside 180 s of the first').toHaveLength(1);
    run(first + LOCK + 400 - g.world.tick);
    expect(presses.length, 'once the 180 s are over, the rule presses again').toBeGreaterThanOrEqual(2);
    expect(presses[1]! - first, 'the second press comes after the lock').toBeGreaterThanOrEqual(LOCK);
  });

  it('control: a hurt Hideout with no enemy value within 600 stays', () => {
    const g = game();
    const hq = g.make('u2050.Hideout', FRAY, HQ.x, HQ.y);
    hq.slots.body!.health = MAX_HEALTH * 0.2;
    hq.slots.body!.maxHealth = MAX_HEALTH;
    g.make('u2050.Ram', KILN, 1900, 1200); // 900 away: outside 600
    g.tick(300);
    expect(g.issued.some(press(HIDEOUT_PACK))).toBe(false);
    expect(g.mine('u2050.Hideout')).toHaveLength(1);
  });
});

/** The Street Hack slot of a structure (read only). */
function readHackSlot(g: G, o: SimObject) {
  const s = g.world.powers.slotsOf(o).find((x) => x.def.id === STREET_HACK);
  if (s === undefined) throw new Error('the Hideout has no Street Hack slot');
  return s;
}

/** The same Hideout layout with the real controller registered in the world (so the checkpoint holds the AI). */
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
  const hq = make('u2050.Hideout', FRAY, HQ.x, HQ.y);
  hq.slots.body!.maxHealth = MAX_HEALTH;
  hq.slots.body!.health = MAX_HEALTH * 0.3;
  for (const y of [1150, 1200, 1250]) make('u2050.Ram', KILN, 1350, y);
  make('u2050.Levy', KILN, 1350 + 30, 1200); // 3 Rams are 1,890 since Kiln costs 10% less: 2,070 with the Levy
  make('u2050.CommandHub', KILN, 2200, 300);
  make('u2050.Cache', FRAY, 150, 1200);
  make('u2050.Camp', FRAY, 1000, 400);
  make('u2050.Ram', KILN, 1000, 500);
  return world;
}

/** Runs to the first tick a Caravan of ours exists (packed, on its escape), checkpoints (leaving `omit` out), restores a twin, runs both on 600 ticks, and returns what differed. */
function conform(omit?: 'missions_'): { atTick: number; failure: string | null } {
  const a = build();
  let atTick = -1;
  for (let i = 0; i < 1500 && atTick < 0; i++) {
    a.step();
    if (a.objects().some((o) => o.template.id === 'u2050.Caravan')) atTick = a.tick;
  }
  if (atTick < 0) throw new Error('the Hideout never packed');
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

describe('the Hideout escape is saved', () => {
  it('a checkpoint taken mid-escape restores to the same hashes, tick for tick and state for state', () => {
    const r = conform();
    expect(r.atTick).toBeGreaterThan(0);
    expect(r.failure).toBeNull();
  }, 300_000); // 2026-12-13: runs two worlds tick for tick, 74 s on a loaded host against the 60 s default (it passes alone)

  it('a checkpoint that leaves the missions out fails inside the pass that saves them (the escape really is saved)', () => {
    let thrown: Error | null = null;
    try {
      conform('missions_');
    } catch (e) {
      thrown = e as Error; // the restored pass reads the missions it no longer has
    }
    expect(thrown, 'the omitted missions make the twin unrunnable (a clean run would be a pass, not a save)').not.toBeNull();
    expect(thrown?.stack ?? '', 'the failure is in CaravanPass.writeHash, not the setup (the Hideout never packed)').toMatch(/CaravanPass\.writeHash/);
  });
});

describe('a stranded Caravan is unpacked (FI-6c-AI G)', () => {
  it('a packed own Caravan that no mission holds unpacks at the nearest legal spot, whatever ended its mission', () => {
    // A healthy Hideout nobody threatens, packed from outside the doctrine: no mission holds the Caravan, as after a mission that found no spot or ran out of time still driving.
    const g = game();
    const hq = g.make('u2050.Hideout', FRAY, HQ.x, HQ.y);
    g.make('u2050.CommandHub', KILN, 2200, 300);
    g.world.enqueue({ type: 'specialPower', player: FRAY, objects: [hq.id], power: HIDEOUT_PACK }, 'ai');
    expect(g.until(() => g.mine('u2050.Caravan').length > 0, 400), 'the Hideout is packed').toBe(true);
    expect(g.missions(), 'nothing holds it').toEqual([]);
    expect(g.until(() => g.mine('u2050.Hideout').length > 0, 1500), 'the Caravan is unpacked into a Hideout again').toBe(true);
    expect(g.mine('u2050.Caravan')).toEqual([]);
    expect(dist(g.mine('u2050.Hideout')[0]!.pos, HQ), 'at the nearest legal spot, where it stood').toBeLessThan(300);
    expect(g.missions(), 'the rescue is over').toEqual([]);
    expect(rejected(g)).toEqual([]);
  });
});
