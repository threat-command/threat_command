// The Nomad's Resurrect rule (aiplayer/doctrine/resurrect.ts, FI-6c-AI R4, docs/components/resurrect.md). The AI is the real one (`AiPlayer` of Fray, player 3), driven one tick at a time as the
// controller drives it; the units and powers are the 2050 rules. Expected numbers are written out by hand: a Ram costs 700 and has 375 health (the rebuilt one 187.5), the channel is 150 ticks,
// the power is ready 1800 ticks after the Nomad exists. The rule's presses must be ones the sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, PlayerSetup, SimEvent, SimObject, World } from '../../src';
import { aiControllerOf, compileContent, createReadonlyView, createSim, flat, realParts, rulesetFromFiles, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { diffGraphs } from '../../src/persist/diff';
import { def, scriptedRng, teamDef } from './harness';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const FOE = 2; // Kiln
const POWER = 'u2050.Ability_NomadResurrect';
/** Ticks after which the power is ready. */
const READY = 1801;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [teamDef('Squad', { units: [{ template: 'u2050.Nomad', min: 1, max: 1 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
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
  const team = (...units: { id: ObjectId }[]): void => {
    const inst = ai.teams.createInstance(0, true);
    for (const u of units) ai.teams.join(inst, u.id);
  };
  const until = (done: () => boolean, max: number): boolean => {
    for (let i = 0; i < max; i++) {
      if (done()) return true;
      tick(1);
    }
    return done();
  };
  return { ...w, ai, issued, events, tick, team, until, rng, ctx };
}
type G = ReturnType<typeof game>;

const press = (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === POWER;
const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const objectsOf = (w: World, template: string, owner: number): SimObject[] => w.objects().filter((o) => o.template.id === template && o.owner === owner);

/** A Fray Nomad at (500, 500), a Kiln Ram wreck 60 east and a Kiln Depot wreck 100 west (the Depot costs more than the Ram), at the tick the power is ready. */
function scene() {
  const g = game();
  const nomad = g.make('u2050.Nomad', ME, 500, 500);
  g.make('u2050.Ram', FOE, 560, 500).slots.body?.kill();
  g.make('u2050.Depot', FOE, 400, 500).slots.body?.kill();
  g.run(READY);
  return { g, nomad };
}

describe('the Nomad rule: Resurrect', () => {
  it('rebuilds the Ram wreck and ignores the dearer Depot wreck, with a press the sim accepts and the Nomad reserved for the channel', () => {
    const { g, nomad } = scene();
    g.team(nomad);
    expect(g.until(() => g.issued.some(press), 90), 'the rule gives a Resurrect order').toBe(true);
    const order = g.issued.find(press)!;
    expect(order.objects).toEqual([nomad.id]);
    const wreck = g.world.get(order.target as ObjectId)!;
    expect([wreck.pos.x, wreck.pos.y], 'the target is the Ram wreck, not the Depot wreck').toEqual([560, 500]);
    g.tick(2);
    expect(g.ai.doctrine.abilities.passHolds(nomad.id), 'reserved while it channels').toBe(true);
    expect(g.until(() => objectsOf(g.world, 'u2050.Ram', ME).length === 1, 200), 'the Ram is rebuilt').toBe(true);
    expect(objectsOf(g.world, 'u2050.Ram', ME)[0]!.slots.body!.health).toBe(207.5);
    g.tick(8);
    expect(g.ai.doctrine.abilities.passHolds(nomad.id), 'released when the channel ends').toBe(false);
    expect(g.ai.doctrine.abilities.openMissions()).toEqual([]);
    expect(rejected(g)).toEqual([]);
  });

  it('does not send the Nomad toward a Caravan wreck outside its cast range', () => {
    const g = game();
    const nomad = g.make('u2050.Nomad', ME, 500, 500);
    g.make('u2050.Caravan', ME, 700, 500).slots.body!.kill();
    g.run(READY);
    g.team(nomad);
    g.tick(90);
    expect(g.issued.some((c) => c.type === 'move' && c.objects.includes(nomad.id))).toBe(false);
    expect(g.ai.doctrine.abilities.openMissions()).toEqual([]);
  });

  it('control: with an armed enemy 200 from the wreck it does not start', () => {
    const { g, nomad } = scene();
    sturdy(g.make('u2050.Ram', FOE, 560, 700));
    g.team(nomad);
    g.tick(240);
    expect(g.issued.some(press)).toBe(false);
    expect(g.ai.doctrine.abilities.passHolds(nomad.id)).toBe(false);
  });

  it('control: only a structure wreck near, or a Nomad whose power is not ready, and it stays quiet', () => {
    const g = game();
    const nomad = g.make('u2050.Nomad', ME, 500, 500);
    g.make('u2050.Depot', FOE, 400, 500).slots.body?.kill();
    g.run(READY);
    g.team(nomad);
    g.tick(240);
    expect(g.issued.some(press)).toBe(false);
    const young = game();
    const n2 = young.make('u2050.Nomad', ME, 500, 500);
    young.make('u2050.Ram', FOE, 560, 500).slots.body?.kill();
    young.run(300);
    young.team(n2);
    young.tick(120);
    expect(young.issued.some(press)).toBe(false);
  });

  it('a team order given mid-channel does not reach the Nomad, and after the mission the Nomad goes back to its team\'s order', () => {
    const { g, nomad } = scene();
    g.team(nomad);
    g.ai.issue({ type: 'attackMove', player: ME, objects: [nomad.id], to: { x: 900, y: 500 } });
    expect(g.until(() => g.issued.some(press), 90)).toBe(true);
    g.tick(10);
    const before = g.issued.length;
    g.ai.issue({ type: 'move', player: ME, objects: [nomad.id], to: { x: 100, y: 100 } });
    expect(g.issued.length, 'the team order was screened out').toBe(before);
    expect(g.until(() => objectsOf(g.world, 'u2050.Ram', ME).length === 1, 200), 'the channel was not broken').toBe(true);
    g.tick(8);
    const back = g.issued.slice(before).find((c) => c.type === 'attackMove' && c.objects[0] === nomad.id);
    expect(back, 'the Nomad is sent back to its attack-move').toBeDefined();
  });

  it('a run with nothing to decide draws no random number', () => {
    const g = game();
    g.make('u2050.Nomad', ME, 500, 500);
    g.run(READY);
    g.tick(120); // the scripted rng throws on a draw
    expect(g.issued.some(press)).toBe(false);
  });
});

// ---- a checkpoint mid-channel ---------------------------------------------------------------------------------------------------------------------------------

function build(): { world: World; nomad: SimObject } {
  const content = compileContent(rulesetFromFiles(loadU2050Files()));
  const map = flat(600, 600, 0);
  const parts = realParts(map, content);
  const players: PlayerSetup[] = [
    { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 3, relation: 'enemies' }] },
    { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
    { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  ];
  const world = createSim({ seed: 1, content: parts.content ?? content, map, players, factories: parts.factories, services: parts.services, debugCommands: true });
  parts.bind?.(world);
  const controller = parts.controllers?.(ME, { difficulty: 'normal', doctrine: ['abilities'] }, world);
  if (controller === null || controller === undefined) throw new Error('no controller');
  world.addController(controller);
  const make = (template: string, owner: number, x: number, y: number): SimObject => {
    const o = world.create(template, owner, { x, y, z: 0 }, 0);
    world.buildComplete(o);
    return o;
  };
  const nomad = make('u2050.Nomad', ME, 500, 500);
  make('u2050.Ram', FOE, 560, 500).slots.body?.kill();
  return { world, nomad };
}

describe('save and reload inside the Resurrect channel', () => {
  const hex = (n: number): string => (n >>> 0).toString(16);

  function conform(omit: boolean): string | null {
    const a = build();
    let at = -1;
    for (let i = 0; i < 2400 && at < 0; i++) {
      a.world.step();
      if (aiControllerOf(createReadonlyView(a.world), ME)?.doctrine.abilities.passHolds(a.nomad.id) === true && a.world.tick > 1801 + 40) at = a.world.tick;
    }
    if (at < 0) throw new Error('the mission never opened');
    const cp = a.world.checkpoint(omit ? { omit: { field: 'passes', match: (v: object) => v.constructor.name === 'Abilities' && 'passes' in v } } : {});
    const t = build();
    t.world.restore(JSON.parse(JSON.stringify(cp)), { skipHashCheck: true });
    if (hex(a.world.hash()) !== hex(t.world.hash())) return `world hash after the restore: ${hex(t.world.hash())} vs ${hex(a.world.hash())}`;
    if (hex(a.world.controllersHash()) !== hex(t.world.controllersHash())) return `controllers hash after the restore: ${hex(t.world.controllersHash())} vs ${hex(a.world.controllersHash())}`;
    for (let i = 0; i < 400; i++) {
      a.world.step();
      t.world.step();
      if (hex(a.world.hash()) !== hex(t.world.hash())) return `world hash ${i + 1} ticks on`;
      if (hex(a.world.controllersHash()) !== hex(t.world.controllersHash())) return `controllers hash ${i + 1} ticks on`;
    }
    const ca = a.world.checkpoint();
    const cb = t.world.checkpoint();
    const d = diffGraphs(ca.graph, cb.graph, ca.externals, cb.externals);
    return d === null ? null : `${d.path}: ${d.a} vs ${d.b}`;
  }

  it('the restored game agrees tick for tick and state for state, and finishes the channel', () => {
    expect(conform(false)).toBeNull();
  });

  it('a checkpoint that leaves the passes out fails (the mission really is saved)', () => {
    let failure: string | null;
    try {
      failure = conform(true);
    } catch (e) {
      failure = `threw: ${(e as Error).message}`;
    }
    expect(failure).not.toBeNull();
    expect(failure).not.toContain('never opened');
  });
});
