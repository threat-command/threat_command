// The unit-ability registry (docs/plans/2050-ai-roster.md section 5, task R5). Each mechanic's rule fires its power on a fitting target, and a unit that fired goes back to the order
// its team gave it. The AI is the real one (`AiPlayer`), driven one tick at a time as the controller drives it (`world.step`, then `ai.update`); the units, buildings and powers
// are the 2050 rules (`u2050World`). Each test's first assertion is that the rule chose its own target, so a rule that fires on nothing cannot pass.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, DoctrineFeature, ObjectId } from '../../src';
import { createHashWriter, createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 3; // Fray: the AI
const ENEMY = 1; // Argent
const ENEMY2 = 2; // Kiln
const TO = { x: 900, y: 200 };
const P = (name: string) => `u2050.Ability_${name}`;

/** A 2050 game with the AI of Fray (player 3). Team 0 of its plan is 'Squad'; `team` puts units into an instance of it. */
function game(features: readonly DoctrineFeature[] = ['abilities']) {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionFray', teams: [teamDef('Squad', { units: [{ template: 'u2050.Levy', min: 1, max: 1 }] })] }), [...features]));
  const issued: Command[] = [];
  const ctx = (): ControllerCtx => ({
    tick: w.world.tick,
    world: view,
    rng: scriptedRng(),
    issue: (c) => {
      issued.push(c);
      w.world.enqueue(c, 'ai');
    },
    emit: () => {},
  });
  ai.ctx = ctx();
  ai.w = view;
  const g = {
    ...w,
    ai,
    issued,
    /** One tick as the controller runs it: the world steps, then the AI updates on the new state. */
    tick(n = 1): void {
      for (let i = 0; i < n; i++) {
        w.run(1);
        ai.update(ctx());
      }
    },
    /** Ticks until `done` holds, at most `max` ticks. */
    until(done: () => boolean, max: number): boolean {
      for (let i = 0; i < max; i++) {
        if (done()) return true;
        g.tick(1);
      }
      return done();
    },
    /** The AI gives a team order (through `issue`, so the team's current order is remembered). */
    order(c: Command): void {
      ai.ctx = ctx();
      ai.issue(c);
    },
    /** Grants an upgrade to an object (the debug command); a paused power's module is unpaused by its upgrade, as the 2050 content has it. */
    grant(o: { id: ObjectId }, upgrade: string): void {
      w.world.enqueue({ type: 'debug.setUpgrade', player: ME, objects: [o.id], upgrade, on: true });
      w.run(2);
    },
    /** Puts units into one active instance of the AI's team 0, as the team logic does. */
    team(...units: { id: ObjectId }[]): void {
      const inst = ai.teams.createInstance(0, true);
      for (const u of units) ai.teams.join(inst, u.id);
    },
  };
  return g;
}

type G = ReturnType<typeof game>;
type PowerOrder = Extract<Command, { type: 'specialPower' }>;

/** The first command `want` accepts, once the AI has given one within `max` ticks; its index in `issued`, or -1. */
function firstIndex(g: G, want: (c: Command) => boolean, max: number): number {
  g.until(() => g.issued.some(want), max);
  return g.issued.findIndex(want);
}

/** True when `c` is `order` given to this one unit (same type and fields, objects narrowed to the unit). */
function isOrderFor(c: Command, order: Command, unit: { id: ObjectId }): boolean {
  if (c.type !== order.type || !('objects' in c) || c.objects.length !== 1 || c.objects[0] !== unit.id) return false;
  const body = (x: Command) => JSON.stringify({ ...x, objects: undefined });
  return body(c) === body(order);
}

/**
 * The unit fires its power: the rule's order is issued, and the unit then spends the power's module (it is no longer ready). A unit that walks to its target spends it on
 * arrival, so this waits for that. Then the unit goes back to the order its team gave it. Returns the power order.
 */
function firesThenRejoins(g: G, unit: { id: ObjectId }, fitting: (c: Command) => boolean, order: Command, max = 4000): PowerOrder {
  const at = firstIndex(g, fitting, max);
  expect(at, 'the rule gives its power order').toBeGreaterThanOrEqual(0);
  const kind = (g.issued[at] as PowerOrder).power;
  const spent = (): boolean => [...g.world.powers.modulesOf(ME, kind)].some((s) => s.object.id === unit.id && !s.isReady());
  expect(g.until(spent, 1500), 'the power is spent by the unit').toBe(true);
  expect(g.until(() => g.issued.slice(at + 1).some((c) => isOrderFor(c, order, unit)), 1600), 'the unit rejoins its team order').toBe(true);
  return g.issued[at] as PowerOrder;
}

/** Gives a structure or vehicle enough health to outlive the power's reload: the enemy would otherwise kill it first, and the rule would have no target. */
function sturdy(o: { slots: { body?: { health: number; maxHealth: number } } }): void {
  const body = o.slots.body!;
  body.maxHealth = 100000;
  body.health = 100000;
}

const powerOf = (name: string, more: (c: PowerOrder) => boolean = () => true) => (c: Command): boolean => c.type === 'specialPower' && c.power === P(name) && more(c);

describe('unit abilities: a rule fires its power on a fitting target, and the unit rejoins its team order', () => {
  it('launches the jet pack at an enemy gatherer, then the Nomad rejoins its order (jetPack)', () => {
    const g = game();
    const nomad = g.make('u2050.Nomad', ME, 200, 200);
    g.run(2800); // the jet pack is ready 2700 ticks after the Nomad is trained
    g.team(nomad);
    const order: Command = { type: 'attackMove', player: ME, objects: [nomad.id], to: TO };
    g.order(order);
    g.make('u2050.Hauler', ENEMY, 1400, 200);
    const fired = firesThenRejoins(g, nomad, powerOf('NomadJetPack', (c) => c.pos !== undefined), order);
    expect(fired.objects).toEqual([nomad.id]);
  });

  it('a unit that rejoins its team does not get an order on an object that has since been destroyed (the Null Directive Mites told back into a dead Core)', () => {
    const g = game();
    const nomad = g.make('u2050.Nomad', ME, 200, 200);
    const bunker = g.make('u2050.CommandBunker', ENEMY, 800, 800);
    g.team(nomad);
    g.order({ type: 'attackObject', player: ME, objects: [nomad.id], target: bunker.id });
    const abilities = g.ai.doctrine.abilities;
    const rejoin = (): void => (abilities as unknown as { rejoin(o: { id: ObjectId }): void }).rejoin({ id: nomad.id });
    const before = g.issued.length;
    rejoin();
    expect(g.issued.slice(before), 'a live target: the order is given again').toMatchObject([{ type: 'attackObject', objects: [nomad.id], target: bunker.id }]);
    g.world.enqueue({ type: 'debug.kill', player: ENEMY, objects: [bunker.id] }, 'ai');
    g.run(60);
    expect(g.world.get(bunker.id), 'the target is gone').toBeUndefined();
    const after = g.issued.length;
    rejoin();
    expect(g.issued.slice(after), 'a dead target: no order is given').toEqual([]);
  });

  it('launches the blackout once enough units are engaged near an enemy structure (blackout)', () => {
    const g = game();
    const bo = g.make('u2050.Blackout', ME, 300, 300);
    for (let i = 0; i < 4; i++) g.make('u2050.Reactor', ME, 400 + i * 60, 300);
    const bunker = g.make('u2050.CommandBunker', ENEMY, 800, 800);
    const stalkers = [0, 1, 2, 3].map((i) => g.make('u2050.Stalker', ME, 700 + i * 12, 800));
    g.run(4600); // the Blackout is ready 4500 ticks after it is built
    for (const s of stalkers) g.order({ type: 'attackObject', player: ME, objects: [s.id], target: bunker.id });
    expect(g.until(() => g.issued.some((c) => c.type === 'specialPower' && c.power === 'u2050.Power_Blackout'), 300)).toBe(true);
    expect(g.issued.find((c) => c.type === 'specialPower' && c.power === 'u2050.Power_Blackout')).toMatchObject({ objects: [bo.id] });
  });

  it('hacks from a Core with three hackers inside (hackPower)', () => {
    const g = game();
    const core = g.make('u2050.Core', ME, 400, 400);
    g.make('u2050.Reactor', ENEMY, 1200, 400);
    g.make('u2050.CommandBunker', ENEMY2, 1300, 500);
    g.grant(core, 'u2050.Upgrade_HackUplink'); // the hack module is locked until the uplink is bought
    const mites = [0, 1, 2].map((i) => g.make('u2050.Mite', ME, 440 + i * 12, 360));
    g.team(...mites);
    g.order({ type: 'enter', player: ME, objects: mites.map((m) => m.id), target: core.id });
    expect(g.until(() => core.slots.contain!.used() === 3, 900)).toBe(true);
    expect(g.until(() => g.issued.some((c) => c.type === 'specialPower' && c.power === 'u2050.Power_Hack'), 7000)).toBe(true); // reload 180 s
    expect(g.issued.find((c) => c.type === 'specialPower' && c.power === 'u2050.Power_Hack')).toMatchObject({ objects: [core.id] });
  });

  describe('the Sensor stake (sensorStake, FI-6a-3): dropped at the Dart\'s feet when its wave is engaged, three weapon units stand near and no node covers them', () => {
    const STAKE = 'u2050.Power_SensorStake';
    const stake = (c: Command): boolean => c.type === 'specialPower' && c.power === STAKE;
    /** A Dart and `n` Sabres near it, the Sabres ordered at an enemy Depot 300 off; the power is ready 1800 ticks after the Dart exists. */
    const wave = (n: number, hub = false) => {
      const g = game();
      const dart = g.make('u2050.Dart', ME, 400, 400);
      if (hub) g.make('u2050.CommandHub', ME, 400, 470); // a joined node: the Mesh covers the wave
      const sabres = Array.from({ length: n }, (_v, i) => g.make('u2050.Sabre', ME, 440 + i * 25, 400));
      const depot = g.make('u2050.Depot', ENEMY, 720, 400);
      sturdy(depot);
      g.run(1850);
      g.team(dart, ...sabres);
      for (const s of sabres) g.order({ type: 'attackObject', player: ME, objects: [s.id], target: depot.id });
      return { g, dart };
    };

    it('with the Dart and two Sabres engaged and no node near, the rule drops a stake at the Dart\'s own position', () => {
      const { g, dart } = wave(2);
      expect(g.until(() => g.issued.some(stake), 600)).toBe(true);
      expect(g.issued.find(stake)).toMatchObject({ objects: [dart.id], pos: { x: dart.pos.x, y: dart.pos.y } });
    });

    it('with only one Sabre (two weapon units near the Dart) it holds, on the same board', () => {
      const { g } = wave(1);
      g.tick(600);
      expect(g.issued.some(stake)).toBe(false);
    });

    it('with a Command Hub beside them (the Mesh already covers the wave) it holds', () => {
      const { g } = wave(2, true);
      g.tick(600);
      expect(g.issued.some(stake)).toBe(false);
    });
  });

  it('with the feature off, no ability order is given and nothing is pending', () => {
    const g = game([]);
    const levy = g.make('u2050.Levy', ME, 200, 200);
    g.make('u2050.Depot', ENEMY, 330, 200);
    g.team(levy);
    g.order({ type: 'attackMove', player: ME, objects: [levy.id], to: TO });
    g.tick(900);
    expect(g.issued.filter((c) => c.type === 'specialPower')).toEqual([]);
    expect(g.ai.doctrine.abilities.pending.size).toBe(0);
  });
});

describe('the global plans through the registry: each fires when its rule says it should, and holds when it should not', () => {
  const jetOrder = (c: Command): boolean => c.type === 'specialPower' && c.power === P('NomadJetPack');
  const hackOrder = (c: Command): boolean => c.type === 'specialPower' && c.power === 'u2050.Power_Hack';
  const blackoutOrder = (c: Command): boolean => c.type === 'specialPower' && c.power === 'u2050.Power_Blackout';

  /** A ready Nomad at (200, 200) and an enemy Hauler at (1400, 200); with `guarded`, a Blockhouse (750 of anti-ground weapons) 50 from the Hauler. */
  function jetBoard(guarded: boolean) {
    const g = game();
    g.make('u2050.Nomad', ME, 200, 200);
    g.run(2800); // the jet pack is ready 2700 ticks after the Nomad is trained
    g.make('u2050.Hauler', ENEMY, 1400, 200);
    if (guarded) g.make('u2050.Blockhouse', ENEMY, 1450, 200); // the Hauler's defence is 750, at or above the 400 limit
    return g;
  }

  it('the jet pack holds while the only gatherer is defended at or above its limit, and fires on the same board without the guns', () => {
    const open = jetBoard(false);
    expect(open.until(() => open.issued.some(jetOrder), 600), 'the open board fires').toBe(true);
    const guarded = jetBoard(true);
    guarded.tick(600);
    expect(guarded.issued.some(jetOrder)).toBe(false);
  });

  it('the jet pack goes for a gatherer, supply or power structure only: an unarmed Camp alone in reach is no target', () => {
    const g = game();
    g.make('u2050.Nomad', ME, 200, 200);
    g.run(2800);
    g.make('u2050.Camp', ENEMY, 900, 200);
    g.tick(600);
    expect(g.issued.some(jetOrder)).toBe(false);
  });

  it('the hack holds with two hackers inside and launches once a third is in, at the enemy, in the power category', () => {
    const g = game();
    const core = g.make('u2050.Core', ME, 400, 400);
    g.make('u2050.Reactor', ENEMY, 1200, 400);
    g.make('u2050.CommandBunker', ENEMY2, 1300, 500);
    g.grant(core, 'u2050.Upgrade_HackUplink'); // the hack module is locked until the uplink is bought
    const mites = [0, 1].map((i) => g.make('u2050.Mite', ME, 440 + i * 12, 360));
    g.order({ type: 'enter', player: ME, objects: mites.map((m) => m.id), target: core.id });
    expect(g.until(() => core.slots.contain!.used() === 2, 900)).toBe(true);
    g.tick(900);
    expect(g.issued.some(hackOrder)).toBe(false); // two inside, three wanted
    const late = g.make('u2050.Mite', ME, 436, 372); // a third Mite, beside the Core, goes in
    g.order({ type: 'enter', player: ME, objects: [late.id], target: core.id });
    expect(g.until(() => core.slots.contain!.used() === 3, 900)).toBe(true);
    expect(g.until(() => g.issued.some(hackOrder), 600)).toBe(true);
    expect(g.issued.find(hackOrder)).toMatchObject({ objects: [core.id], targetPlayer: ENEMY, category: 'power' });
  });

  it('the blackout holds with two units engaged near an enemy structure, and launches when a third engages', () => {
    const g = game();
    const bo = g.make('u2050.Blackout', ME, 300, 300);
    for (let i = 0; i < 4; i++) g.make('u2050.Reactor', ME, 400 + i * 60, 300);
    const bunker = g.make('u2050.CommandBunker', ENEMY, 800, 800);
    const stalkers = [0, 1].map((i) => g.make('u2050.Stalker', ME, 700 + i * 12, 800));
    for (const s of stalkers) sturdy(s); // they must outlive the wait below
    g.run(4600); // the Blackout is ready 4500 ticks after it is built
    g.order({ type: 'attackObject', player: ME, objects: stalkers.map((s) => s.id), target: bunker.id });
    g.tick(300);
    expect(g.issued.some(blackoutOrder)).toBe(false); // two engaged, three wanted
    const third = g.make('u2050.Stalker', ME, 200, 800); // a third, far off: it walks in to engage
    sturdy(third);
    g.order({ type: 'attackObject', player: ME, objects: [third.id], target: bunker.id });
    expect(g.until(() => g.issued.some(blackoutOrder), 2000)).toBe(true);
    expect(g.issued.find(blackoutOrder)).toMatchObject({ objects: [bo.id] });
  });
});

describe('the registry in the hash: only with the feature on', () => {
  /** The AI's hash after a stretch of a game in which a Levy has a capture to make, with the features given. */
  const hashAfter = (features: readonly DoctrineFeature[]): number => {
    const g = game(features);
    const levy = g.make('u2050.Levy', ME, 200, 200);
    g.make('u2050.Depot', ENEMY, 330, 200);
    g.team(levy);
    g.order({ type: 'attackMove', player: ME, objects: [levy.id], to: TO });
    g.tick(300);
    const h = createHashWriter();
    g.ai.writeHash(h);
    return h.digest();
  };

  it('a game with the feature on hashes differently from the same game with it off, and the same game twice agrees', () => {
    expect(hashAfter(['abilities'])).not.toBe(hashAfter([]));
    expect(hashAfter(['abilities'])).toBe(hashAfter(['abilities']));
  });
});
