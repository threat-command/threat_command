// The Nanite Cloud rule (aiplayer/doctrine/droneCloud.ts, FI-7 S1, reworked 2026-11-25). The AI is the real one (`AiPlayer` of Argent, player 1), driven one tick at a time as the controller drives it;
// the structures, units and the power are the 2050 rules (Orbital Lance, Fusion Plant, Depot, Sabre). The Lance's power is ready 270 s (8100 ticks) after it stands, so every test first runs the world
// that long without the AI. An object is worth its build cost times min(1, 1,500 / maximum health) (1,500 is what the cloud does to it in 20 s), a unit at half: a Depot 1700 x 1 = 1,700, a Sabre
// 1050 x 1 x 0.5 = 525, a Command Bunker 2200 x 1,500 / 2600 = 1,269, a Fusion Plant 650 x 1 = 650. The floor is 1,500. The first assertion of each test is the rule's own choice, and every press the AI makes must be one the sim accepts (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const POWER = 'u2050.Power_DroneCloud';
const CLOUD = 'u2050.DroneCloudSwarm';
/** The Lance's power is ready this many ticks after it stands. */
const READY = 8110;

function game() {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent' }), ['abilities']));
  const issued: Command[] = [];
  const aiEvents: { type: string; rule?: string; source?: number }[] = [];
  const rng = scriptedRng();
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: (e) => { aiEvents.push(e); } });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
    }
  };
  return { ...w, ai, issued, aiEvents, events, tick };
}
type G = ReturnType<typeof game>;

const presses = (g: G): Command[] => g.issued.filter((c) => c.type === 'specialPower' && c.power === POWER);
const moves = (g: G): Extract<Command, { type: 'move' }>[] => g.issued.filter((c): c is Extract<Command, { type: 'move' }> => c.type === 'move');
const rule = (g: G, name: string) => g.aiEvents.filter((e) => e.type === 'aiRule' && e.rule === name);
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const clouds = (g: G): SimObject[] => [...g.world.objects()].filter((o) => o.template.id === CLOUD);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** The Argent base: a Lance with a power plant, built at tick 0 so the power is ready at READY. */
function base(g: G): void {
  g.make('u2050.OrbitalLance', ME, 200, 200);
  g.make('u2050.FusionPlant', ME, 200, 360);
}

/** `n` Kiln Depots (1,700 each to the cloud) in a tight block round (x, y). */
function depots(g: G, n: number, x: number, y: number): SimObject[] {
  const out: SimObject[] = [];
  for (let i = 0; i < n; i++) out.push(g.make('u2050.Depot', FOE, x + 70 * (i % 2), y + 70 * Math.floor(i / 2)));
  return out;
}

/** `n` Kiln Sabres (525 each to the cloud) in a tight block round (x, y). */
function sabres(g: G, n: number, x: number, y: number): SimObject[] {
  const out: SimObject[] = [];
  for (let i = 0; i < n; i++) out.push(g.make('u2050.Sabre', FOE, x + 40 * (i % 2), y + 40 * Math.floor(i / 2)));
  return out;
}

describe('the Nanite Cloud rule: fire', () => {
  it('four Depots (6,800) and none of its own units anywhere near: it presses the power over them, the sim accepts it, and a cloud appears there', () => {
    const g = game();
    base(g);
    g.run(READY);
    depots(g, 4, 1500, 1500);
    g.tick(60);
    const orders = presses(g);
    expect(orders, 'the rule presses the power once').toHaveLength(1);
    const order = orders[0] as Extract<Command, { type: 'specialPower' }>;
    expect(dist(order.pos!, { x: 1535, y: 1535 }), 'over the Depots, within the cloud of them').toBeLessThan(225);
    expect(rule(g, 'droneCloud')).toHaveLength(1);
    g.tick(10);
    expect(rejected(g)).toEqual([]);
    expect(clouds(g), 'the cloud stands').toHaveLength(1);
    expect(dist(clouds(g)[0]!.pos, order.pos!), 'where it was aimed').toBeLessThan(5);
  });

  it('four Sabres (2,100, units at half) with none of its own near: it presses too, the cloud does the damage itself', () => {
    const g = game();
    base(g);
    g.run(READY);
    sabres(g, 4, 1500, 1500);
    g.tick(60);
    expect(presses(g)).toHaveLength(1);
    g.tick(10);
    expect(rejected(g)).toEqual([]);
    expect(clouds(g)).toHaveLength(1);
  });

  it('it stays quiet below the floor: two Fusion Plants are worth 1,300, under 1,500', () => {
    const g = game();
    base(g);
    g.run(READY);
    g.make('u2050.FusionPlant', FOE, 1500, 1500);
    g.make('u2050.FusionPlant', FOE, 1570, 1500);
    g.tick(300);
    expect(presses(g)).toEqual([]);
    expect(clouds(g)).toEqual([]);
  });

  it('it values what the cloud can destroy, not the price: a lone Command Bunker costs 2,200 but has 2,600 hit points, the cloud does 1,500 of them, so it is worth 1,269 and the AI stays quiet', () => {
    const g = game();
    base(g);
    g.run(READY);
    g.make('u2050.CommandBunker', FOE, 1500, 1500);
    g.tick(300);
    expect(presses(g)).toEqual([]);
  });

  it('it stays quiet while the power is still charging (the same Depots, 400 ticks before it is ready)', () => {
    const g = game();
    base(g);
    g.run(READY - 400);
    depots(g, 4, 1500, 1500);
    g.tick(200);
    expect(presses(g)).toEqual([]);
  });

  it('it stays quiet at about half charge: the timer view gives percent as 0 to 100, so 50 is not ready (a test of "percent >= 1" would have called it ready)', () => {
    const g = game();
    base(g);
    g.run(Math.floor(READY / 2));
    depots(g, 4, 1500, 1500);
    g.tick(20);
    expect(presses(g)).toEqual([]);
  });
});

describe('the Nanite Cloud rule: steer', () => {
  it('it moves the cloud after a cluster that moves: the Depots it covered are gone, a group 250 away takes their place, and the cloud is sent there', () => {
    const g = game();
    base(g);
    g.run(READY);
    const first = depots(g, 4, 1500, 1500);
    g.tick(60);
    expect(clouds(g)).toHaveLength(1);
    const cloud = clouds(g)[0]!;
    const id: ObjectId = cloud.id;
    const startX = cloud.pos.x; // the object is live: read the place now
    for (const r of first) g.world.enqueue({ type: 'debug.kill', player: FOE, objects: [r.id] });
    depots(g, 4, 1750, 1500);
    g.tick(70);
    const orders = moves(g).filter((m) => m.objects[0] === id);
    expect(orders.length, 'the rule steers the cloud').toBeGreaterThanOrEqual(1);
    expect(dist(orders[orders.length - 1]!.to, { x: 1785, y: 1535 }), 'after the new group').toBeLessThan(100);
    expect(rule(g, 'cloudSteer').length).toBeGreaterThanOrEqual(1);
    g.tick(240);
    expect(g.world.get(id)!.pos.x, 'the cloud has set off east').toBeGreaterThan(startX + 150);
    expect(rejected(g)).toEqual([]);
  });

  it('it does not look past 300: a group 400 away is not chased, the cloud stays', () => {
    const g = game();
    base(g);
    g.run(READY);
    const first = depots(g, 4, 1500, 1500);
    g.tick(60);
    const id = clouds(g)[0]!.id;
    for (const r of first) g.world.enqueue({ type: 'debug.kill', player: FOE, objects: [r.id] });
    depots(g, 4, 1900, 1500);
    g.tick(150);
    expect(moves(g).filter((m) => m.objects[0] === id)).toEqual([]);
  });

  it('it does not order the cloud again while it is already going to the spot: one order for a cluster that stays put', () => {
    const g = game();
    base(g);
    g.run(READY);
    depots(g, 4, 1500, 1500);
    g.tick(60);
    const id = clouds(g)[0]!.id;
    g.tick(400);
    expect(moves(g).filter((m) => m.objects[0] === id).length, 'at most one order after the first look').toBeLessThanOrEqual(1);
  });
});
