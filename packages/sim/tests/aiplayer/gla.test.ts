// The GLA additions of the skirmish AI (aiplayer/gla.ts, docs/components/skirmish-ai.md "GLA"): the script kinds the three generals' lists use, the worker branches of the planner and the
// holes of the base plan. The AI is the real one (`AiPlayer`), the world `fixture:glaC`. Mutation 21: a random timer drawn from anywhere but the controller's own stream.
import { describe, expect, it } from 'vitest';
import type { AiScriptDef, SimObject } from '../../src';
import { skirmishMap } from '../fixtures/skirmish';
import { hasStatus, setStatus } from '../../src/core/status';
import { isGathering } from '../../src/aiplayer/economy';
import { act, cond, script, teamDef } from './harness';
import { glaAi } from './glaHarness';

const T = { team: { named: 'T' } };
const ZONE = { area: { map: 'CombatZone' } };

describe('setRandomTimer and setRandomMsecTimer draw from the controller\'s own stream (mutation 21)', () => {
  it('the timer takes the scripted draw of ctx.rng, clamped to the range, and the logic stream is untouched', () => {
    const g = glaAi({ rng: [45, 31] });
    const logicBefore = [...g.world.rng.getState()];
    g.run(act('setRandomTimer', 'timerA', 30, 60));
    g.run(act('setRandomMsecTimer', 'timerB', 30, 60));
    expect(g.ai.rules.getCounter('timerA')).toBe(45);
    expect(g.ai.rules.getCounter('timerB')).toBe(31);
    expect(g.rng.queue).toEqual([]); // both draws came from the controller's stream
    expect([...g.world.rng.getState()]).toEqual(logicBefore); // and none from the logic stream
  });
  it('a reversed range is read low to high, and each timer counts down and expires', () => {
    const g = glaAi({ rng: [3] });
    g.run(act('setRandomTimer', 'timerA', 9, 1));
    expect(g.ai.rules.getCounter('timerA')).toBe(3);
    g.tick(2);
    expect(g.ai.rules.timerExpired('timerA')).toBe(false);
    g.tick(1);
    expect(g.ai.rules.timerExpired('timerA')).toBe(true);
  });
});

describe('teamIncreasePriority', () => {
  it('adds the team\'s success increase to its priority', () => {
    const g = glaAi({ teams: [teamDef('T', { priority: 5, successIncrease: 2 })] });
    g.tick(1);
    g.ai.teams.createInstance(0, true);
    expect(g.ai.teams.priorityOf(0)).toBe(5);
    g.run(act('teamIncreasePriority', T));
    expect(g.ai.teams.priorityOf(0)).toBe(7);
  });
});

describe('playerTriggeredSpecialPower and playerCompletedSpecialPower (the queue of ScriptEngine.cpp:7362-7432)', () => {
  const watch = (kind: string, power: string, player: unknown = { player: 'this' }): AiScriptDef =>
    script(`on ${kind}`, { when: [[cond(kind, player, power)]], then: [act('incrementCounter', 'n', 1)] });

  it('true once per firing of the power, then false until it fires again', () => {
    const g = glaAi({ scripts: [watch('playerTriggeredSpecialPower', 'fxgc.PowerHq')] });
    const hq = g.spawn('fxgc.Hq', 1, 300, 300);
    g.tick(5);
    expect(g.ai.rules.getCounter('n')).toBe(0);
    g.world.enqueue({ type: 'specialPowerConstruct', player: 1, objects: [hq.id], power: 'fxgc.PowerHq', pos: { x: 500, y: 500 }, yaw: 0 });
    g.tick(5);
    expect(g.ai.rules.getCounter('n')).toBe(1);
    g.tick(20);
    expect(g.ai.rules.getCounter('n')).toBe(1); // the note was consumed by the first evaluation
  });

  it('is about the player the condition names, and the power it names', () => {
    const g = glaAi({ scripts: [watch('playerTriggeredSpecialPower', 'fxgc.PowerHq', { player: { named: 'FactionUsa' } }), watch('playerTriggeredSpecialPower', 'fxgc.PowerSilo')] });
    const hq = g.spawn('fxgc.Hq', 1, 300, 300);
    g.world.enqueue({ type: 'specialPowerConstruct', player: 1, objects: [hq.id], power: 'fxgc.PowerHq', pos: { x: 500, y: 500 }, yaw: 0 });
    g.tick(10);
    expect(g.ai.rules.getCounter('n')).toBe(0); // the GLA fired it, not USA; and PowerSilo never fired
  });

  it('the completed note comes from the event of the power\'s object finishing, the first match is consumed', () => {
    const g = glaAi({ scripts: [watch('playerCompletedSpecialPower', 'fxgc.PowerHq')] });
    g.tick(2);
    g.inject({ type: 'specialPowerCompleted', tick: 0, player: 1, power: 'fxgc.PowerHq', creator: 7, object: 9 });
    g.inject({ type: 'specialPowerCompleted', tick: 0, player: 1, power: 'fxgc.PowerHq', creator: 8, object: 10 });
    g.tick(1);
    expect(g.ai.rules.getCounter('n')).toBe(1); // the script ran once this tick and consumed one note
    g.tick(1);
    expect(g.ai.rules.getCounter('n')).toBe(2); // the second note is still waiting
    g.tick(3);
    expect(g.ai.rules.getCounter('n')).toBe(2);
  });

  it('a plan that never asks about powers keeps no notes (its controller hash is what it was)', () => {
    const g = glaAi({ scripts: [] });
    g.inject({ type: 'specialPowerFired', tick: 0, player: 1, power: 'fxgc.PowerHq', source: 3 });
    g.tick(3);
    expect(g.ai.powerNotes.size()).toBe(0);
  });
});

describe('teamEnteredAreaEntirely (Team::didAllEnter)', () => {
  const plan = (): AiScriptDef => script('entered', { when: [[cond('teamEnteredAreaEntirely', T, ZONE, 3)]], then: [act('incrementCounter', 'n', 1)] });
  function game() {
    const g = glaAi({ map: skirmishMap(), teams: [teamDef('T', { units: [{ template: 'fx.Ranger', min: 2, max: 2 }] })], scripts: [plan()] });
    const a = g.spawn('fx.Ranger', 1, 300, 600);
    const b = g.spawn('fx.Ranger', 1, 300, 640);
    g.tick(1);
    const team = g.ai.teams.createInstance(0, true);
    g.ai.teams.join(team, a.id);
    g.ai.teams.join(team, b.id);
    return { g, a, b };
  }
  it('true while the team has just come in, then false once the entry is older than a tick', () => {
    const { g, a, b } = game();
    g.tick(3);
    expect(g.ai.rules.getCounter('n')).toBe(0);
    // both cross the line at x = 400 together
    a.pos.x = 410; b.pos.x = 410;
    g.world.services.partition.update(a);
    g.world.services.partition.update(b);
    g.tick(1);
    expect(g.ai.rules.getCounter('n')).toBe(1);
    g.tick(1);
    expect(g.ai.rules.getCounter('n')).toBe(2); // the flag lasts the frame it happened and the next
    g.tick(5);
    expect(g.ai.rules.getCounter('n')).toBe(2);
  });
  it('false while a member that did not just enter is still outside', () => {
    const { g, a } = game();
    g.tick(3);
    a.pos.x = 410;
    g.world.services.partition.update(a);
    g.tick(2);
    expect(g.ai.rules.getCounter('n')).toBe(0); // b is outside
  });
  it('the first look at a unit already inside is not an entry', () => {
    const g = glaAi({ map: skirmishMap(), teams: [teamDef('T')], scripts: [plan()] });
    const a = g.spawn('fx.Ranger', 1, 500, 500);
    g.tick(1);
    g.ai.teams.join(g.ai.teams.createInstance(0, true), a.id);
    g.tick(5);
    expect(g.ai.rules.getCounter('n')).toBe(0);
  });
  it('units that cannot use the surfaces named are not considered (a flyer with ground and water only)', () => {
    const { g, a, b } = game();
    g.tick(3);
    a.pos.x = 410; b.pos.x = 410;
    g.world.services.partition.update(a);
    g.world.services.partition.update(b);
    g.tick(1);
    expect(g.ai.rules.getCounter('n')).toBe(1);
    // surfaces 8 (air): nobody on the team flies, so nothing is considered and the answer is no
    expect(g.holds('teamEnteredAreaEntirely', T, ZONE, 8)).toBe(false);
  });
});

describe('teamSomeHaveObjectStatus', () => {
  it('true when some member has the status, false when none does', () => {
    const g = glaAi({ teams: [teamDef('T')] });
    const a = g.spawn('fx.Ranger', 1, 300, 300);
    const b = g.spawn('fx.Ranger', 1, 330, 300);
    g.tick(1);
    const team = g.ai.teams.createInstance(0, true);
    g.ai.teams.join(team, a.id);
    g.ai.teams.join(team, b.id);
    expect(g.holds('teamSomeHaveObjectStatus', T, 'stealthed')).toBe(false);
    setStatus(b.status, 'stealthed');
    expect(g.holds('teamSomeHaveObjectStatus', T, 'stealthed')).toBe(true);
    expect(g.holds('teamSomeHaveObjectStatus', T, 'detected')).toBe(false);
    expect(hasStatus(a.status, 'stealthed')).toBe(false);
  });
});

describe('aiBuildTypeNearestTeam (AIPlayer::buildSpecificBuildingNearestTeam)', () => {
  const build = (g: ReturnType<typeof glaAi>): void => g.run(act('aiBuildTypeNearestTeam', { player: 'this' }, 'fx.Barracks', T));
  it('team on a spot where the building would overlap something: a priority build at the nearest legal spot', () => {
    const g = glaAi({ map: skirmishMap(), teams: [teamDef('T')] });
    const a = g.spawn('fx.Ranger', 1, 500, 500);
    g.tick(1);
    g.ai.teams.join(g.ai.teams.createInstance(0, true), a.id);
    g.spawn('fxgc.Hut', 2, 500, 500); // something is in the way
    build(g);
    const entry = g.ai.base.entries[0];
    expect(entry?.template).toBe('fx.Barracks');
    expect(entry?.priority).toBe(true);
    const d = Math.hypot((entry?.pos.x ?? 0) - 500, (entry?.pos.y ?? 0) - 500);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(250);
  });
  it('team on open ground: EA builds nothing (its `valid` flag is only set by the search)', () => {
    const g = glaAi({ map: skirmishMap(), teams: [teamDef('T')] });
    const a = g.spawn('fx.Ranger', 1, 500, 500);
    g.tick(1);
    g.ai.teams.join(g.ai.teams.createInstance(0, true), a.id);
    build(g);
    expect(g.ai.base.entries).toHaveLength(0);
  });
  it('an empty team, an unknown template or another player builds nothing', () => {
    const g = glaAi({ map: skirmishMap(), teams: [teamDef('T')] });
    g.tick(1);
    g.ai.teams.createInstance(0, true);
    build(g);
    g.run(act('aiBuildTypeNearestTeam', { player: 'this' }, 'fx.Nothing', T));
    g.run(act('aiBuildTypeNearestTeam', { player: { named: 'FactionUsa' } }, 'fx.Barracks', T));
    expect(g.ai.base.entries).toHaveLength(0);
  });
});

describe('teamGuardInTunnelNetwork (AITNGuard.cpp)', () => {
  function game() {
    const g = glaAi({ teams: [teamDef('T', { units: [{ template: 'fx.Ranger', min: 2, max: 2 }] })] });
    const tunnel = g.spawn('fxg.TunnelA', 1, 600, 600);
    const a = g.spawn('fx.Ranger', 1, 560, 600);
    const b = g.spawn('fx.Ranger', 1, 560, 640);
    g.tick(1);
    const team = g.ai.teams.createInstance(0, true);
    g.ai.teams.join(team, a.id);
    g.ai.teams.join(team, b.id);
    g.run(act('teamGuardInTunnelNetwork', T));
    return { g, tunnel, a, b };
  }
  it('the team walks into the nearest own tunnel and waits inside', () => {
    const { g, tunnel, a, b } = game();
    g.tick(240);
    expect(a.containedBy).toBe(tunnel.id);
    expect(b.containedBy).toBe(tunnel.id);
    expect(g.world.players[1]?.tunnels.used()).toBe(2);
  });
  it('an enemy near the tunnel brings the members out to attack it, and when it is gone they go back in', () => {
    const { g, tunnel, a, b } = game();
    g.tick(240);
    const enemy = g.spawn('fx.Ranger', 2, 640, 600);
    g.tick(150);
    expect(g.commandsOf('exit').length).toBeGreaterThan(0);
    expect(g.commandsOf('attackObject').some((c) => c.target === enemy.id)).toBe(true);
    g.tick(600);
    expect(hasStatus(enemy.status, 'destroyed')).toBe(true);
    g.tick(400);
    expect(a.containedBy === tunnel.id || b.containedBy === tunnel.id).toBe(true);
  });
  it('with no tunnel it does nothing, and a team that is gone is forgotten', () => {
    const g = glaAi({ teams: [teamDef('T')] });
    const a = g.spawn('fx.Ranger', 1, 560, 600);
    g.tick(1);
    const team = g.ai.teams.createInstance(0, true);
    g.ai.teams.join(team, a.id);
    g.run(act('teamGuardInTunnelNetwork', T));
    g.tick(200);
    expect(g.commandsOf('enter')).toEqual([]);
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [a.id] });
    g.tick(5);
    // an empty team is dissolved by the team machinery, and its guard order goes with it
    expect(g.ai.teams.instances.includes(team) ? team.tunnelGuard : undefined).toBeUndefined();
  });
});

// ── the worker branches (AIPlayer.cpp:3236-3243 and 1089-1124) ──────────────────────────────────────────────────────────────────────────────
interface FakeTruck { boxes(): number; ferrying?: boolean; wanting?: boolean; isCurrentlyFerryingSupplies?(): boolean; isForcedIntoWantingState?(): boolean }

/** A dozer that is also a gatherer: a plain fixture dozer given the supply-truck slot of a worker (what `ai.worker` provides). */
function worker(g: ReturnType<typeof glaAi>, x: number, y: number, state: { boxes?: number; ferrying?: boolean; wanting?: boolean } = {}): SimObject {
  const o = g.spawn('fx.Dozer', 1, x, y);
  const truck: FakeTruck = {
    boxes: () => state.boxes ?? 0,
    isCurrentlyFerryingSupplies: () => state.ferrying === true,
    isForcedIntoWantingState: () => state.wanting === true,
  };
  (o.slots as { supplyTruck?: unknown }).supplyTruck = truck;
  return o;
}

describe('the planner and workers', () => {
  it('a worker that is ferrying supplies or forced into wanting is not taken as the dozer (mutation 8)', () => {
    for (const state of [{ ferrying: true }, { wanting: true }]) {
      const g = glaAi();
      const w = worker(g, 300, 300, state);
      g.tick(1);
      expect(isGathering(g.ai.tv.mineById.get(w.id) as never)).toBe(true);
      expect(g.ai.econ.findDozer({ x: 300, y: 300 })).toBeNull();
    }
  });
  it('a worker whose slot reports neither state counts as ferrying while it carries boxes', () => {
    const g = glaAi();
    const w = g.spawn('fx.Dozer', 1, 300, 300);
    let boxes = 1;
    (w.slots as { supplyTruck?: unknown }).supplyTruck = { boxes: () => boxes };
    g.tick(1);
    expect(g.ai.econ.findDozer({ x: 300, y: 300 })).toBeNull();
    boxes = 0;
    expect(g.ai.econ.findDozer({ x: 300, y: 300 })?.id).toBe(w.id);
  });
  it('an idle worker is taken like any dozer, and a plain dozer is preferred nowhere over it (nearest idle wins)', () => {
    const g = glaAi();
    const w = worker(g, 300, 300);
    const d = g.spawn('fx.Dozer', 1, 900, 900);
    g.tick(1);
    expect(g.ai.econ.findDozer({ x: 320, y: 300 })?.id).toBe(w.id);
    expect(g.ai.econ.findDozer({ x: 880, y: 900 })?.id).toBe(d.id);
  });
  it('a busy gatherer is skipped but a plain dozer in reach is used', () => {
    const g = glaAi();
    worker(g, 300, 300, { ferrying: true });
    const d = g.spawn('fx.Dozer', 1, 900, 900);
    g.tick(1);
    expect(g.ai.econ.findDozer({ x: 300, y: 300 })?.id).toBe(d.id);
  });
  it('a worker queued as a gatherer is sent to a supply centre that wants gatherers, not counted as a new dozer', () => {
    const g = glaAi();
    const centre = g.spawn('fx.SupplyCenter', 1, 400, 400);
    g.tick(1);
    g.ai.base.entries.push({
      template: 'fx.SupplyCenter', pos: { x: 400, y: 400 }, yaw: 0, rebuilds: 0, initiallyBuilt: false, automatic: false, priority: false, objectId: centre.id, timestamp: 1,
      underConstruction: false, supply: true, desiredGatherers: 2, currentGatherers: 0, pendingTick: 0, placed: { x: 400, y: 400 }, retryTick: 0,
    });
    const w = worker(g, 300, 300);
    g.tick(1);
    const entry = g.ai.base.entries.at(-1);
    const gatherersBefore = entry?.currentGatherers ?? 0;
    g.ai.econ.sendWorkerToGather(g.ai.tv.mineById.get(w.id) as never);
    expect(g.commandsOf('dock').filter((c) => c.objects.includes(w.id))).toEqual([expect.objectContaining({ objects: [w.id], target: centre.id })]);
    expect(entry?.currentGatherers).toBe(gatherersBefore + 1);
  });
});

describe('a worker queued as a dozer (AIPlayer.cpp:1097)', () => {
  it('when every worker is gathering the AI queues one more as a DOZER: the train carries gather:false so the supply-centre exit does not send it gathering too (the 112-worker loop of demo-vs-stealth)', () => {
    const g = glaAi({ money: 5000 });
    g.spawn('fx.CommandCenter', 1, 150, 150);
    worker(g, 300, 300, { ferrying: true });
    g.tick(2);
    g.issued.length = 0;
    expect(g.ai.econ.findDozer({ x: 300, y: 300 })).toBeNull(); // its only worker is gathering: it needs a dozer
    const trains = g.commandsOf('train');
    expect(trains).toHaveLength(1);
    expect(trains[0]).toMatchObject({ template: 'fx.Dozer', gather: false });
  });
  it('a gatherer order does not carry the flag (EA keeps the force for it and docks it)', () => {
    const g = glaAi({ money: 5000 });
    g.spawn('fx.CommandCenter', 1, 150, 150);
    g.tick(2);
    g.issued.length = 0;
    g.ai.econ.startTraining({ template: 'fx.Dozer', factory: 0, numCompleted: 0, numRequired: 1, required: true, gatherer: true, issuedTick: 0 }, true);
    const trains = g.commandsOf('train');
    expect(trains).toHaveLength(1);
    expect(trains[0]).not.toHaveProperty('gather');
  });
});

describe('holes in the base plan (AISkirmishPlayer.cpp:125-147, AIPlayer.cpp:152-179)', () => {
  function game() {
    const g = glaAi();
    const rax = g.spawn('fxgc.Barracks', 1, 500, 500);
    const dozer = g.spawn('fx.Dozer', 1, 300, 300);
    void dozer;
    g.tick(2);
    g.ai.base.entries.push({
      template: 'fxgc.Barracks', pos: { x: 500, y: 500 }, yaw: 0, rebuilds: 1, initiallyBuilt: false, automatic: true, priority: false, objectId: rax.id, timestamp: 1,
      underConstruction: false, supply: false, desiredGatherers: 0, currentGatherers: 0, pendingTick: 0, placed: { x: 500, y: 500 }, retryTick: 0,
    });
    g.ai.base.readyToBuild = true;
    g.ai.base.buildDelay = 0;
    return { g, rax, entry: g.ai.base.entries[0]! };
  }
  it('a destroyed building that left a hole keeps its entry on the hole: it is "being rebuilt" and is not planned again', () => {
    const { g, rax, entry } = game();
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [rax.id] });
    const hole = g.spawn('fxgc.Hole', 1, 500, 500); // RebuildHoleExposeDie makes the hole in the building's own death
    g.tick(130);
    expect(entry.objectId).toBe(hole.id);
    expect(entry.viaHole).toBe(hole.id);
    expect(g.commandsOf('build').filter((c) => c.template === 'fxgc.Barracks')).toEqual([]);
  });
  it('when the hole\'s worker finishes the building the entry holds the new building, not a free slot', () => {
    const { g, rax, entry } = game();
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [rax.id] });
    const hole = g.spawn('fxgc.Hole', 1, 500, 500);
    g.tick(130);
    const site = g.world.create('fxgc.Barracks', 1, { x: 500, y: 500, z: 0 }, 0);
    g.world.buildComplete(site);
    site.producer = hole.id;
    g.world.destroy(hole.id);
    g.tick(3);
    expect(entry.objectId).toBe(site.id);
    expect(entry.viaHole ?? 0).toBe(0);
    g.tick(1200);
    expect(g.commandsOf('build').filter((c) => c.template === 'fxgc.Barracks')).toEqual([]);
  });
  it('a hole that dies without a building leaves the entry free to be planned again after the rebuild delay', () => {
    const { g, rax, entry } = game();
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [rax.id] });
    const hole = g.spawn('fxgc.Hole', 1, 500, 500);
    g.tick(130);
    g.world.destroy(hole.id);
    g.tick(130);
    expect(entry.objectId).toBe(0);
    expect(entry.viaHole ?? 0).toBe(0);
  });
  it('a destroyed building with no hole is planned again as before', () => {
    const { g, rax, entry } = game();
    g.world.enqueue({ type: 'debug.kill', player: 1, objects: [rax.id] });
    g.tick(130);
    expect(entry.objectId).toBe(0);
    expect(entry.timestamp).toBeGreaterThan(0);
  });
});
