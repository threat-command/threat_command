// The Mender's Recall and the Vigil's Projector rules (aiplayer/doctrine/abilities.ts, FI-6a-8, docs/components/recall-projector.md). The AI is the real one (`AiPlayer` of Argent, player 1), driven
// one tick at a time as the controller drives it; the units and powers are the 2050 rules. The first assertion of each test is that the rule chose to press, and no press the AI makes may be one
// the sim refuses (no `commandRejected`).
import { describe, expect, it } from 'vitest';
import type { Command, ContainSlot, ControllerCtx, ObjectId, SimEvent } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';

const ME = 1; // Argent: the AI
const FOE = 2; // Kiln
const RECALL = 'u2050.Ability_MenderRecall';
const PROJECTOR = 'u2050.Ability_VigilProjector';
/** Ticks after which both powers are ready (the longer reload is 45 s). */
const READY = 1400;

function game(unit: string) {
  const w = u2050World(1);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ME, 'normal', withDoctrine(def({ faction: 'u2050.FactionArgent', teams: [teamDef('Squad', { units: [{ template: unit, min: 1, max: 1 }] })] }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  const ruled: Extract<SimEvent, { type: 'aiRule' }>[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: (e) => { if (e.type === 'aiRule') ruled.push(e); } });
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
  return { ...w, ai, issued, events, ruled, tick, team, until, rng };
}
type G = ReturnType<typeof game>;

const press = (power: string) => (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === power;
const sturdy = (o: { slots: { body?: { health: number; maxHealth: number } } }): void => {
  o.slots.body!.maxHealth = 100000;
  o.slots.body!.health = 100000;
};
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');

/** A Mender carrying two Wardens, with an own Muster Point at (200, 500); the world at the tick Recall is ready. */
function mender(g: G) {
  g.make('u2050.MusterPoint', ME, 200, 500);
  const m = g.make('u2050.Mender', ME, 700, 500);
  const riders = [0, 1].map((i) => g.make('u2050.Warden', ME, 690, 480 + i * 12));
  for (const r of riders) (m.slots.contain as ContainSlot).add(r);
  g.run(READY);
  g.team(m);
  return { m, riders };
}

describe('the Mender rule: Recall', () => {
  it('fires when the carried infantry are below half their health, and the sim puts them at the Muster Point', () => {
    const g = game('u2050.Mender');
    const { m, riders } = mender(g);
    for (const r of riders) r.slots.body!.health = r.slots.body!.maxHealth * 0.3;
    expect(g.until(() => g.issued.some(press(RECALL)), 60), 'the rule gives a Recall order').toBe(true);
    expect(g.issued.find(press(RECALL))!.objects).toEqual([m.id]);
    g.tick(4);
    expect(g.events.filter((e) => e.type === 'teleported')).toHaveLength(2);
    for (const r of riders) expect(Math.hypot(r.pos.x - 200, r.pos.y - 500)).toBeLessThan(110);
    expect(rejected(g)).toEqual([]);
  });

  it('fires for a Mender at under 30% of its own health, even with whole passengers; holds when everybody is well, and when nobody is carried', () => {
    const well = game('u2050.Mender');
    mender(well);
    well.tick(120);
    expect(well.issued.some(press(RECALL))).toBe(false);

    const hurt = game('u2050.Mender');
    const { m } = mender(hurt);
    m.slots.body!.health = m.slots.body!.maxHealth * 0.2;
    expect(hurt.until(() => hurt.issued.some(press(RECALL)), 60)).toBe(true);
    expect(rejected(hurt)).toEqual([]);

    const empty = game('u2050.Mender');
    const { m: m2, riders } = mender(empty);
    for (const r of riders) (m2.slots.contain as ContainSlot).remove(r);
    m2.slots.body!.health = m2.slots.body!.maxHealth * 0.2;
    empty.tick(120);
    expect(empty.issued.some(press(RECALL))).toBe(false);
  });

  it('holds when there is no Muster Point to go to (the verdict refuses), and never sends a press the sim refuses', () => {
    const g = game('u2050.Mender');
    const m = g.make('u2050.Mender', ME, 700, 500);
    const r = g.make('u2050.Warden', ME, 690, 480);
    (m.slots.contain as ContainSlot).add(r);
    r.slots.body!.health = r.slots.body!.maxHealth * 0.2;
    g.run(READY);
    g.team(m);
    g.tick(120);
    expect(g.issued.some(press(RECALL))).toBe(false);
    expect(rejected(g)).toEqual([]);
  });
});

/** The medevac layout: a Mender and two Wardens of one team in the field, a Muster Point far behind; Recall ready. */
function field(g: G, hurtAt: { x: number; y: number }) {
  g.make('u2050.MusterPoint', ME, 200, 500);
  const m = g.make('u2050.Mender', ME, 700, 500);
  const hurt = g.make('u2050.Warden', ME, hurtAt.x, hurtAt.y);
  const well = g.make('u2050.Warden', ME, 690, 540);
  g.run(READY);
  g.team(m, hurt, well);
  return { m, hurt, well };
}
const enters = (g: G, target: ObjectId) => g.issued.filter((c): c is Extract<Command, { type: 'enter' }> => c.type === 'enter' && c.target === target);

describe('the Mender rule: medevac', () => {
  it('orders a hurt Warden of its team into the Mender, then Recall sends it to the Muster Point; the healthy Warden is left alone', () => {
    const g = game('u2050.Mender');
    const { m, hurt, well } = field(g, { x: 660, y: 500 });
    hurt.slots.body!.health = hurt.slots.body!.maxHealth * 0.3;
    expect(g.until(() => enters(g, m.id).length > 0, 60), 'the rule gives an enter order').toBe(true);
    expect(enters(g, m.id)[0]!.objects).toEqual([hurt.id]);
    expect(g.ruled.filter((e) => e.rule === 'medevac').map((e) => e.source)).toEqual([m.id]);
    expect(g.until(() => hurt.containedBy !== null, 200), 'the Warden climbs in').toBe(true);
    expect(g.until(() => g.issued.some(press(RECALL)), 90), 'Recall now fires on the carried health').toBe(true);
    g.tick(6);
    expect(Math.hypot(hurt.pos.x - 200, hurt.pos.y - 500)).toBeLessThan(110);
    expect(enters(g, m.id).every((c) => c.objects[0] === hurt.id)).toBe(true);
    expect(well.containedBy).toBeNull();
    expect(rejected(g)).toEqual([]);
  });

  it('holds when everybody is well, when the hurt Warden is out of reach, and when the Mender is full', () => {
    const well = game('u2050.Mender');
    field(well, { x: 660, y: 500 });
    well.tick(200);
    expect(well.issued.filter((c) => c.type === 'enter')).toEqual([]);
    expect(well.ruled.filter((e) => e.rule === 'medevac')).toEqual([]);

    const far = game('u2050.Mender');
    const f = field(far, { x: 1100, y: 500 });
    f.hurt.slots.body!.health = f.hurt.slots.body!.maxHealth * 0.3;
    far.tick(200);
    expect(far.issued.filter((c) => c.type === 'enter')).toEqual([]);

    const full = game('u2050.Mender');
    const u = field(full, { x: 660, y: 500 });
    u.hurt.slots.body!.health = u.hurt.slots.body!.maxHealth * 0.3;
    const carrier = u.m.slots.contain as ContainSlot;
    for (let i = 0; carrier.used() < carrier.capacity() && i < 20; i++) carrier.add(full.make('u2050.Warden', ME, 690, 560 + i));
    full.tick(200);
    expect(full.issued.filter((c) => c.type === 'enter')).toEqual([]);
  });
});

describe('the Vigil rule: Projector', () => {
  it('fires when two armed enemy vehicles are in its front arc within their own range, and the sim raises the wall', () => {
    const g = game('u2050.Vigil');
    const v = g.make('u2050.Vigil', ME, 500, 500);
    sturdy(v);
    g.run(READY);
    for (const y of [470, 530]) sturdy(g.make('u2050.Anvil', FOE, 600, y));
    g.team(v);
    expect(g.until(() => g.issued.some(press(PROJECTOR)), 90), 'the rule gives a Projector order').toBe(true);
    g.tick(4);
    expect(g.world.objects().filter((o) => o.template.id === 'u2050.VigilWall')).toHaveLength(1);
    expect(rejected(g)).toEqual([]);
  });

  it('fires for a single armed enemy vehicle in its front arc within its range (a raid on a base arrives one tank at a time)', () => {
    const g = game('u2050.Vigil');
    const v = g.make('u2050.Vigil', ME, 500, 500);
    sturdy(v);
    g.run(READY);
    sturdy(g.make('u2050.Anvil', FOE, 600, 500));
    g.team(v);
    expect(g.until(() => g.issued.some(press(PROJECTOR)), 90), 'the rule gives a Projector order').toBe(true);
  });

  it('holds with foes only behind it and with foes out of their range', () => {
    const behind = game('u2050.Vigil');
    const v2 = behind.make('u2050.Vigil', ME, 500, 500);
    sturdy(v2);
    behind.run(READY);
    for (const y of [470, 530]) sturdy(behind.make('u2050.Anvil', FOE, 400, y));
    behind.team(v2);
    for (let i = 0; i < 120; i++) { v2.yaw = 0; behind.tick(1); } // the Vigil would turn toward whoever shoots it: hold its heading east
    expect(behind.issued.some(press(PROJECTOR))).toBe(false);

    const far = game('u2050.Vigil');
    const v3 = far.make('u2050.Vigil', ME, 100, 500);
    sturdy(v3);
    far.run(READY);
    for (const y of [470, 530]) sturdy(far.make('u2050.Anvil', FOE, 800, y));
    far.team(v3);
    far.tick(120);
    expect(far.issued.some(press(PROJECTOR))).toBe(false);
  });
});

describe('no random draw', () => {
  it('with nothing to decide each rule gives no order and draws as much from the random stream as the same game without the unit', () => {
    const drawn = (unit: string, withUnit: boolean): { draws: number; g: G } => {
      const g = game(unit);
      const o = withUnit ? g.make(unit, ME, 500, 500) : undefined;
      g.run(READY);
      if (o !== undefined) g.team(o);
      g.rng.queue.push(...Array.from({ length: 50 }, (_v, i) => i + 1));
      g.tick(200);
      return { draws: 50 - g.rng.queue.length, g };
    };
    for (const unit of ['u2050.Mender', 'u2050.Vigil']) {
      const a = drawn(unit, true);
      expect(a.g.issued.filter((c) => c.type === 'specialPower'), unit).toEqual([]);
      expect(rejected(a.g)).toEqual([]);
      expect(a.draws, unit).toBe(drawn(unit, false).draws);
    }
  });
});
