// The Kiln capstone passes (aiplayer/doctrine/unbroken.ts, totalMobilisation.ts, firebreak.ts; K14). The AI is the real one (`AiPlayer` of Kiln, player 2), driven one tick at a time as the controller drives it, on
// the 2050 rules with the Unbroken and Total Mobilisation powers hand-built as K6's test does (their data rows are slice K13's). Each press must be one the sim accepts. None is pressed because it is ready.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { firebreakLine } from '../../src/aiplayer/doctrine/firebreak';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ME = 2; // Kiln: the AI
const FOE = 1; // Argent
const UNBROKEN = 'test.Power_Unbroken';
const MOBILISE = 'test.Power_TotalMobilisation';
const FIREBREAK = 'u2050.Power_Firebreak';
const FIRE_CARD = 'u2050.Science_Firebreak';
type Entry = Record<string, unknown> & { id: string; components?: { key: string; type: string; config: Record<string, unknown> }[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];
const obj = (files: RulesFiles, id: string): Entry => entries(files, 'objects').find((o) => o.id === id)!;
const power = (id: string, kind: string): Entry => ({
  id, power: kind, reloadMs: 300000, requiredScience: null, publicTimer: true, sharedSyncedTimer: true, detectionTimeMs: 0, viewObjectDurationMs: 0, viewObjectRange: 0, radiusCursorRadius: 0, shortcutPower: true, unmapped: [],
});

function edit(files: RulesFiles): void {
  entries(files, 'specialPowers').push(power(UNBROKEN, 'unbroken'), power(MOBILISE, 'totalMobilisation'));
  const bunker = obj(files, 'u2050.CommandBunker').components!;
  bunker.push({ key: 'power.unbroken', type: 'power.unbroken', config: { specialPower: UNBROKEN, startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 20 } });
  bunker.push({ key: 'power.totalMobilisation', type: 'power.totalMobilisation', config: { specialPower: MOBILISE, startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 45 } });
  for (const [slot, id] of [[11, UNBROKEN], [12, MOBILISE]] as const) {
    entries(files, 'commands').push({ id: `cmd.${id}`, action: 'specialPower', object: null, upgrade: null, specialPower: id, sciences: [], weaponSlot: null, options: [], unmapped: [] });
    (entries(files, 'commandSets').find((c) => c.id === 'u2050.Set_CommandBunker')!['slots'] as unknown[]).push({ slot, command: `cmd.${id}` });
  }
  obj(files, 'u2050.DrillYard').components!.push({ key: 'mobilise', type: 'mobilise', config: { template: 'u2050.Levy' } });
  obj(files, 'u2050.Anvil').components!.push({ key: 'unbroken', type: 'unbroken', config: {} });
}

function game(opts: { card?: boolean; queue?: boolean } = {}) {
  const w = u2050World(5, edit, 300);
  const view = createReadonlyView(w.world);
  const bunker = w.make('u2050.CommandBunker', ME, 100, 800);
  w.make('u2050.FusionPlant', ME, 100, 1000);
  if (opts.card !== false) w.world.services.economy.addScience(ME, FIRE_CARD);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionKiln', teams: [teamDef('Squad', { units: [{ template: 'u2050.Anvil', min: 1, max: 1 }] })] }), ['abilities']));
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
  /** Orders a foe to walk to a point (its velocity then points there). */
  const walk = (id: ObjectId, to: { x: number; y: number }): void => {
    w.world.enqueue({ type: 'move', player: FOE, objects: [id], to }, 'player');
  };
  tick(1);
  return { ...w, bunker, ai, view, issued, events, tick, walk };
}
type G = ReturnType<typeof game>;
const pressOf = (g: G, power: string): Command[] => g.issued.filter((c) => c.type === 'specialPower' && c.power === power);
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

/** An own Anvil at `share` of its health that does not die in the test. */
function anvil(g: G, x: number, y: number, share: number): SimObject {
  const u = g.make('u2050.Anvil', ME, x, y);
  u.slots.body!.maxHealth = 100000;
  u.slots.body!.health = 100000 * share;
  return u;
}
/** An enemy unit that does not die in the test. */
function foe(g: G, template: string, x: number, y: number): SimObject {
  const u = g.make(template, FOE, x, y);
  u.slots.body!.maxHealth = 100000;
  u.slots.body!.health = 100000;
  return u;
}
const costOf = (g: G, o: SimObject): number => g.view.queries.calcCostToBuild(o.owner, o.template);

describe('Unbroken', () => {
  it('own Anvils worth 3000 or more under half health with the enemy upon them: pressed once, the sim accepts and the timer runs', () => {
    const g = game();
    const vs: SimObject[] = [];
    for (let i = 0; i < 12 && vs.reduce((s, v) => s + costOf(g, v), 0) < 3000; i++) vs.push(anvil(g, 600 + 30 * i, 800, 0.3));
    const total = vs.reduce((s, v) => s + costOf(g, v), 0);
    expect(total).toBeGreaterThanOrEqual(3000);
    foe(g, 'u2050.Ram', 800, 800);
    g.tick(40);
    const orders = pressOf(g, UNBROKEN);
    expect(orders.length, 'pressed once, not on every scan').toBe(1);
    expect(orders[0]!.objects).toEqual([g.bunker.id]);
    expect(rejected(g)).toEqual([]);
    expect(g.world.players[ME]!.unbrokenUntil).toBeGreaterThan(g.world.tick);
  });

  it('nothing is pressed when ready alone, for healthy vehicles, a hurt group with no fight, too little value, or a missing marker', () => {
    const idle = game();
    idle.tick(60);
    expect(pressOf(idle, UNBROKEN), 'ready and nothing else').toEqual([]);

    const healthy = game();
    for (let i = 0; i < 12; i++) anvil(healthy, 600 + 30 * i, 800, 0.8);
    foe(healthy, 'u2050.Ram', 800, 800);
    healthy.tick(60);
    expect(pressOf(healthy, UNBROKEN), 'vehicles at 80% health').toEqual([]);

    const calm = game();
    for (let i = 0; i < 12; i++) anvil(calm, 600 + 30 * i, 800, 0.3);
    foe(calm, 'u2050.Ram', 2800, 2800);
    calm.tick(60);
    expect(pressOf(calm, UNBROKEN), 'hurt but nobody near and nobody engaged').toEqual([]);

    const few = game();
    anvil(few, 600, 800, 0.3);
    foe(few, 'u2050.Ram', 800, 800);
    few.tick(60);
    expect(pressOf(few, UNBROKEN), 'one hurt vehicle is under 3000').toEqual([]);

    const unmarked = game();
    for (let i = 0; i < 12; i++) {
      const u = unmarked.make('u2050.Warden', ME, 600 + 30 * i, 800); // a vehicle without the marker (K13 marks every Kiln vehicle, the Ram too; an Argent Warden in Kiln hands has none)
      u.slots.body!.maxHealth = 100000;
      u.slots.body!.health = 30000;
    }
    foe(unmarked, 'u2050.Ram', 800, 800);
    unmarked.tick(60);
    expect(pressOf(unmarked, UNBROKEN), 'vehicles that do not carry the marker').toEqual([]);
  });
});

describe('Total Mobilisation', () => {
  /** A built team of own Anvils waiting in the ready queue to be sent: the members are walking to the muster point, so the team is not yet idle and stays queued. */
  function gather(g: G, n: number, template = 'u2050.Anvil'): void {
    const members: ObjectId[] = [];
    for (let i = 0; i < n; i++) {
      const u = g.make(template, ME, 300 + 30 * i, 900);
      g.world.enqueue({ type: 'move', player: ME, objects: [u.id], to: { x: 2500, y: 2500 } }, 'player');
      members.push(u.id);
    }
    const team = { proto: 0, id: 99, members, active: false, created: false, hookArmed: [], recruitable: null, sequential: [], ordersTick: 0, curUnits: n, destroyThreshold: -1, wasIdle: false, seeEnemy: false };
    g.ai.teams.buildQueue.length = 0;
    g.ai.teams.readyQueue.length = 0;
    g.ai.teams.readyQueue.push({ team, orders: [], frameStarted: g.world.tick, priorityBuild: false, reinforcement: false, reinforcementId: 0, sentToStart: false } as never);
  }

  it('a wave gathering (a built team worth 1500 or more waiting to be sent) with a Drill Yard standing: pressed once, accepted, the timer runs', () => {
    const g = game();
    g.make('u2050.DrillYard', ME, 300, 800);
    gather(g, 6);
    g.tick(40);
    expect(g.ai.teams.readyQueue.length, 'the team still waits').toBe(1);
    const orders = pressOf(g, MOBILISE);
    expect(orders.length).toBe(1);
    expect(rejected(g)).toEqual([]);
    expect(g.world.players[ME]!.mobiliseUntil).toBeGreaterThan(g.world.tick);
  });

  it('a gathering team worth under 1500 (two Levies) is not a wave', () => {
    const g = game();
    g.make('u2050.DrillYard', ME, 300, 800);
    gather(g, 2, 'u2050.Levy');
    g.tick(40);
    expect(g.ai.teams.readyQueue.length).toBe(1);
    expect(pressOf(g, MOBILISE)).toEqual([]);
  });

  it('the base attacked (enemy units worth 800 or more beside it), with no wave in the queue: pressed', () => {
    const g = game();
    g.make('u2050.DrillYard', ME, 300, 800);
    g.ai.teams.buildQueue.length = 0;
    g.ai.teams.readyQueue.length = 0;
    foe(g, 'u2050.Ram', 400, 800);
    foe(g, 'u2050.Ram', 420, 820);
    foe(g, 'u2050.Ram', 440, 840);
    g.tick(40);
    expect(pressOf(g, MOBILISE).length).toBe(1);
    expect(rejected(g)).toEqual([]);
  });

  it('nothing is pressed with no wave and no attack, a far or cheap enemy, or no marked producer', () => {
    const quiet = game();
    quiet.make('u2050.DrillYard', ME, 300, 800);
    quiet.ai.teams.buildQueue.length = 0;
    quiet.ai.teams.readyQueue.length = 0;
    quiet.tick(60);
    expect(pressOf(quiet, MOBILISE), 'ready and nothing else').toEqual([]);

    const far = game();
    far.make('u2050.DrillYard', ME, 300, 800);
    far.ai.teams.buildQueue.length = 0;
    far.ai.teams.readyQueue.length = 0;
    foe(far, 'u2050.Ram', 2000, 2000);
    foe(far, 'u2050.Ram', 2020, 2000);
    foe(far, 'u2050.Ram', 2040, 2000);
    far.tick(60);
    expect(pressOf(far, MOBILISE), 'the enemy is 2,000 away').toEqual([]);

    const noYard = game();
    foe(noYard, 'u2050.Ram', 400, 800);
    foe(noYard, 'u2050.Ram', 420, 820);
    foe(noYard, 'u2050.Ram', 440, 840);
    noYard.tick(60);
    expect(pressOf(noYard, MOBILISE), 'no producer carries the marker: nothing to make Levies').toEqual([]);
  });
});

describe('Firebreak', () => {
  /** A wave of Rams 1,000 east of the base walking toward it. */
  function wave(g: G, n = 6): SimObject[] {
    const out: SimObject[] = [];
    for (let i = 0; i < n; i++) {
      const r = foe(g, 'u2050.Ram', 1100 + 30 * (i % 3), 800 + 30 * Math.floor(i / 3));
      g.walk(r.id, { x: 100, y: 800 });
      out.push(r);
    }
    return out;
  }

  it('an enemy wave worth 2500 or more walking at the base: a 600 line across its path, between the wave and the base, accepted by the sim', () => {
    const g = game();
    const rams = wave(g);
    expect(rams.reduce((s, r) => s + costOf(g, r), 0)).toBeGreaterThanOrEqual(2500);
    g.tick(100);
    const orders = pressOf(g, FIREBREAK) as Extract<Command, { type: 'specialPower' }>[];
    expect(orders.length, 'pressed once').toBe(1);
    expect(rejected(g)).toEqual([]);
    const { pos, to } = orders[0]!;
    expect(Math.hypot(to!.x - pos!.x, to!.y - pos!.y)).toBeCloseTo(598, 0);
    // across the path: the line is vertical (the wave comes along the row), and stands between the wave and the base
    expect(Math.abs(to!.x - pos!.x)).toBeLessThan(40);
    const x = (pos!.x + to!.x) / 2;
    expect(x).toBeGreaterThan(100);
    expect(x).toBeLessThan(1100);
  });

  it('nothing is pressed when ready alone, for a wave walking away, a wave at the gates, a cheap wave, or a missing card', () => {
    const idle = game();
    idle.tick(100);
    expect(pressOf(idle, FIREBREAK), 'ready and nothing else').toEqual([]);

    const away = game();
    for (const r of wave(away)) away.walk(r.id, { x: 2800, y: 800 });
    away.tick(100);
    expect(pressOf(away, FIREBREAK), 'the wave walks away').toEqual([]);

    const gates = game();
    for (let i = 0; i < 6; i++) { const r = foe(gates, 'u2050.Ram', 350 + 30 * (i % 3), 800 + 30 * Math.floor(i / 3)); gates.walk(r.id, { x: 100, y: 800 }); }
    gates.tick(100);
    expect(pressOf(gates, FIREBREAK), 'the wave is already at the base').toEqual([]);

    const cheap = game();
    const r = foe(cheap, 'u2050.Ram', 1100, 800);
    cheap.walk(r.id, { x: 100, y: 800 });
    cheap.tick(100);
    expect(pressOf(cheap, FIREBREAK), 'one Ram is not a wave').toEqual([]);

    const none = game({ card: false });
    wave(none);
    none.tick(100);
    expect(pressOf(none, FIREBREAK), 'the card is not held').toEqual([]);
  });

  it('an own unit on the line keeps it undrawn', () => {
    const g = game();
    wave(g);
    for (let i = 0; i < 60 && firebreakLine(g.ai) === null; i++) g.tick(1); // until the walk orders are in and the wave has a velocity
    const line = firebreakLine(g.ai)!;
    expect(line, 'the line is drawn across the wave\'s path').not.toBeNull();
    anvil(g, (line.a.x + line.b.x) / 2, (line.a.y + line.b.y) / 2, 1);
    g.tick(1); // the AI sees its new unit
    expect(firebreakLine(g.ai), 'an own unit stands on it').toBeNull();
  });
});
