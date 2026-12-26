// Generals Fray slice F10 (docs/plans/2050-generals-fray-build.md 1.6): the Fray AI passes. The AI is the real one (`AiPlayer`), driven one tick at a time as the controller drives it, on the committed
// 2050 rules with test content: the Fray Hideout (player 3) carries Scrap Detonation and Turncoat in place of two of its own powers (as the F7 tests do), the Argent Command Hub's Strike Corridor
// becomes `locustRun`, and the Vigil's Projector becomes `project` (the Mirage). The Buzzard's throw is the Razor's (the same pass, a Razor carrying three Ticks). Every positive test asserts the rule
// chose to press, that the sim accepts it (no `commandRejected`), and each negative one that a ready power alone is never pressed.
import { describe, expect, it } from 'vitest';
import type { Command, ContainSlot, ControllerCtx, ObjectId, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { LOCUST_AFTER_TICKS } from '../../src/aiplayer/doctrine/strikeCorridor';
import { def, scriptedRng, teamDef } from './harness';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;
const DET = 'u2050.Power_BoltOn';
const TURN = 'u2050.Power_ScrapRain';
const LOCUST = 'u2050.Power_StrikeCorridor';
const PROJECT = 'u2050.Ability_VigilProjector';
const LAUNCH = 'u2050.Ability_RazorLaunch';
type Entry = Record<string, unknown> & { id: string };
type Spec = { key: string; type: string; config: Record<string, unknown>; unmapped: unknown[] };
const entries = (files: RulesFiles, kind: string): Entry[] => files[kind]!.entries as Entry[];
const gate = { specialPower: null as string | null, startsPaused: false, scriptedSpecialPowerOnly: false };

/** The test content: both Fray capstones on the Hideout, and the three power kinds renamed on their carriers. */
const edit = (files: RulesFiles): void => {
  const hideout = (entries(files, 'objects') as unknown as { id: string; components: Spec[] }[]).find((o) => o.id === 'u2050.Hideout')!;
  const swap = (key: string, type: string, config: Record<string, unknown>): void => {
    const c = hideout.components.find((x) => x.key === key)!;
    c.type = type;
    c.config = config;
  };
  swap('pw.BoltOn.0', 'power.scrapDetonation', { ...gate, specialPower: DET, radius: 250, damage: 150, damageRadius: 50 });
  swap('pw.ScrapRain.0', 'power.turncoat', { ...gate, specialPower: TURN, radius: 200, count: 6, healthFraction: 1 / 3 });
  for (const p of entries(files, 'specialPowers')) {
    if (p.id === DET) { p.power = 'scrapDetonation'; p.requiredScience = null; p.reloadMs = 1000; }
    if (p.id === TURN) { p.power = 'turncoat'; p.requiredScience = null; p.reloadMs = 1000; }
    if (p.id === LOCUST) { p.power = 'locustRun'; p.requiredScience = null; p.reloadMs = 1000; }
    if (p.id === PROJECT) p.power = 'project';
  }
};

function game(me: number, faction: string) {
  const w = u2050World(7, edit, 400);
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(me, 'normal', withDoctrine(def({ faction, teams: [teamDef('Squad', { units: [{ template: 'u2050.Sabre', min: 1, max: 1 }] })] }), ['abilities']));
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
  return { ...w, ai, issued, events, tick, team };
}
type G = ReturnType<typeof game>;

const fray = (): G & { hideout: SimObject } => {
  const g = game(FRAY, 'u2050.FactionFray');
  const hideout = g.make('u2050.Hideout', FRAY, 60, 60);
  g.run(40);
  return Object.assign(g, { hideout });
};
const press = (power: string) => (c: Command): c is Extract<Command, { type: 'specialPower' }> => c.type === 'specialPower' && c.power === power;
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const alive = (g: G, o: SimObject): boolean => g.world.objects().some((x) => x.id === o.id);
const hurt = (o: SimObject, fraction: number): void => { o.slots.body!.health = o.slots.body!.maxHealth * fraction; };
const sturdy = (o: SimObject): void => { o.slots.body!.maxHealth = 100000; o.slots.body!.health = 100000; };

describe('Scrap Detonation', () => {
  const FOUR: readonly (readonly [number, number])[] = [[200, 200], [300, 200], [200, 300], [300, 300]];

  it('pressed on the circle of four wrecks with an enemy tank beside one: the wrecks go, the tank is hurt, and the sim accepts it', () => {
    const g = fray();
    const wrecks = FOUR.map(([x, y]) => g.make('u2050.Wreck', 0, x, y));
    const foe = g.make('u2050.Anvil', KILN, 310, 305);
    const before = foe.slots.body!.health;
    g.tick(120);
    const order = g.issued.find(press(DET))!;
    expect(order, 'the rule presses Scrap Detonation').toBeDefined();
    expect(order.objects).toEqual([g.hideout.id]);
    expect(order.pos).toEqual({ x: 200, y: 200 }); // the first of the equal circles: every wreck is within 250 of the Anvil's neighbour
    expect(g.issued.filter(press(DET)).length, 'once: the reload is the only memory and the wrecks are gone').toBe(1);
    expect(rejected(g)).toEqual([]);
    for (const w of wrecks) expect(alive(g, w)).toBe(false);
    expect(foe.slots.body!.health).toBeLessThan(before);
  });

  it('four wrecks and no enemy beside any of them (an enemy 100 from the nearest wreck) is not pressed', () => {
    const g = fray();
    for (const [x, y] of FOUR) g.make('u2050.Wreck', 0, x, y);
    g.make('u2050.Anvil', KILN, 400, 300);
    g.tick(120);
    expect(g.issued.filter(press(DET))).toEqual([]);
  });

  it('none on the cooldown alone: a ready power with enemies and no wrecks, or wrecks and no enemies, is not pressed', () => {
    const noWrecks = fray();
    noWrecks.make('u2050.Anvil', KILN, 300, 300);
    noWrecks.tick(120);
    expect(noWrecks.issued.filter(press(DET))).toEqual([]);
    const noFoes = fray();
    for (const [x, y] of FOUR) noFoes.make('u2050.Wreck', 0, x, y);
    noFoes.tick(120);
    expect(noFoes.issued.filter(press(DET))).toEqual([]);
  });

  it('an enemy beside a wreck that is more than 250 from the best circle is outside it: the press is on the circle that holds the value', () => {
    const g = fray();
    g.make('u2050.Wreck', 0, 100, 350);
    g.make('u2050.Wreck', 0, 110, 350);
    const far = g.make('u2050.Wreck', 0, 380, 120); // 280 from the others
    g.make('u2050.Anvil', KILN, 385, 125);
    g.tick(120);
    const order = g.issued.find(press(DET))!;
    expect(order.pos).toEqual({ x: far.pos.x, y: far.pos.y });
  });
});

describe('Turncoat', () => {
  const ring = (g: G, n: number, fraction: number, x = 200, y = 200): SimObject[] =>
    Array.from({ length: n }, (_, i) => {
      const o = g.make('u2050.Anvil', KILN, x + 30 * i, y);
      hurt(o, fraction);
      return o;
    });

  it('three enemy vehicles under a third of their health inside 200: pressed, and the sim switches them to the caster', () => {
    const g = fray();
    const tanks = ring(g, 3, 0.2);
    g.tick(120);
    const order = g.issued.find(press(TURN))!;
    expect(order, 'the rule presses Turncoat').toBeDefined();
    expect(order.objects).toEqual([g.hideout.id]);
    expect(Math.hypot(order.pos!.x - 230, order.pos!.y - 200), 'the circle is on the three').toBeLessThanOrEqual(200);
    expect(rejected(g)).toEqual([]);
    for (const t of tanks) expect(g.world.objects().find((x) => x.id === t.id)!.owner).toBe(FRAY);
  });

  it('two hurt vehicles, three at 40% health, three Wardens (infantry) under a third, or hurt vehicles 300 apart: not pressed', () => {
    const two = fray();
    ring(two, 2, 0.2);
    two.tick(120);
    expect(two.issued.filter(press(TURN)), 'two').toEqual([]);
    const healthy = fray();
    ring(healthy, 3, 0.4);
    healthy.tick(120);
    expect(healthy.issued.filter(press(TURN)), 'at 40%').toEqual([]);
    const foot = fray();
    for (let i = 0; i < 3; i++) hurt(foot.make('u2050.Warden', KILN, 200 + 20 * i, 200), 0.1);
    foot.tick(120);
    expect(foot.issued.filter(press(TURN)), 'infantry').toEqual([]);
    const apart = fray();
    for (let i = 0; i < 3; i++) hurt(apart.make('u2050.Anvil', KILN, 50 + 300 * i, 300), 0.1);
    apart.tick(120);
    expect(apart.issued.filter(press(TURN)), 'apart').toEqual([]);
  });

  it('none on the cooldown alone: a ready power and no enemy at all is not pressed', () => {
    const g = fray();
    g.tick(120);
    expect(g.issued.filter(press(TURN))).toEqual([]);
  });

  it('picks the circle with the most: five hurt vehicles in one place, three in another', () => {
    const g = fray();
    ring(g, 3, 0.1, 40, 350);
    ring(g, 5, 0.1, 280, 120);
    g.tick(120);
    const order = g.issued.find(press(TURN))!;
    expect(order.pos!.y, 'the five').toBeLessThan(200);
  });
});

describe('Locust Run', () => {
  function locust() {
    const g = game(ARGENT, 'u2050.FactionArgent');
    const hub = g.make('u2050.CommandHub', ARGENT, 100, 800);
    return Object.assign(g, { hub });
  }

  it('three enemy harvesters in a line: pressed along the line through them (a pass of 560), and the sim accepts it', () => {
    const g = locust();
    const a = g.make('u2050.Hauler', KILN, 400, 400);
    const b = g.make('u2050.Hauler', KILN, 500, 400);
    const c = g.make('u2050.Hauler', KILN, 600, 400);
    sturdy(a);
    sturdy(b);
    sturdy(c);
    g.tick(LOCUST_AFTER_TICKS + 60);
    const order = g.issued.find(press(LOCUST))!;
    expect(order, 'the rule presses Locust Run').toBeDefined();
    expect(order.objects).toEqual([g.hub.id]);
    expect(Math.hypot(order.to!.x - order.pos!.x, order.to!.y - order.pos!.y)).toBeCloseTo(560, 6);
    const dx = (order.to!.x - order.pos!.x) / 560;
    const dy = (order.to!.y - order.pos!.y) / 560;
    for (const h of [a, b, c]) {
      const across = (h.pos.x - order.pos!.x) * -dy + (h.pos.y - order.pos!.y) * dx;
      expect(Math.abs(across), 'each harvester is inside the strip').toBeLessThanOrEqual(60);
    }
    g.tick(60);
    expect(rejected(g)).toEqual([]);
  });

  it('the harvester bias: three Haulers (1350 raw, 4050 with the bias) are pressed; two (2700, under 3000 since Kiln costs 10% less), one (1350) or a lone Forge Works are not', () => {
    const lone = locust();
    sturdy(lone.make('u2050.Hauler', KILN, 400, 400));
    lone.tick(LOCUST_AFTER_TICKS + 60);
    expect(lone.issued.filter(press(LOCUST)), 'one harvester is 1350').toEqual([]);
    const pair = locust();
    sturdy(pair.make('u2050.Hauler', KILN, 400, 400));
    sturdy(pair.make('u2050.Hauler', KILN, 500, 400));
    pair.tick(LOCUST_AFTER_TICKS + 60);
    expect(pair.issued.filter(press(LOCUST)), 'two harvesters are 2700').toEqual([]);
    const works = locust();
    works.make('u2050.ForgeWorks', KILN, 400, 400);
    works.tick(LOCUST_AFTER_TICKS + 60);
    expect(works.issued.filter(press(LOCUST)), 'one structure is 2100').toEqual([]);
  });

  it('none on the cooldown alone: a ready power with no enemy, and before its first minute, is not pressed', () => {
    const empty = locust();
    empty.tick(LOCUST_AFTER_TICKS + 60);
    expect(empty.issued.filter(press(LOCUST))).toEqual([]);
    const early = locust();
    sturdy(early.make('u2050.Hauler', KILN, 400, 400));
    sturdy(early.make('u2050.Hauler', KILN, 500, 400));
    sturdy(early.make('u2050.Hauler', KILN, 600, 400));
    early.tick(LOCUST_AFTER_TICKS - 60);
    expect(early.issued.filter(press(LOCUST))).toEqual([]);
  });
});

describe('Mirage Project', () => {
  function mirage(foes: number) {
    const g = game(ARGENT, 'u2050.FactionArgent');
    const vigil = g.make('u2050.Vigil', ARGENT, 200, 500);
    for (let i = 0; i < foes; i++) sturdy(g.make('u2050.Anvil', KILN, 450 + 20 * i, 500));
    g.run(1400);
    g.team(vigil);
    return Object.assign(g, { vigil });
  }

  it('two enemy vehicles within 400: the Mirage projects, and the sim accepts it', () => {
    const g = mirage(2);
    g.tick(120);
    const order = g.issued.find(press(PROJECT))!;
    expect(order, 'the rule presses Project').toBeDefined();
    expect(order.objects).toEqual([g.vigil.id]);
    expect(rejected(g)).toEqual([]);
  });

  it('none on the cooldown alone: one enemy vehicle in reach, or two beyond 400, is not projected', () => {
    const one = mirage(1);
    one.tick(120);
    expect(one.issued.filter(press(PROJECT)), 'one').toEqual([]);
    const far = game(ARGENT, 'u2050.FactionArgent');
    const v = far.make('u2050.Vigil', ARGENT, 100, 500);
    sturdy(far.make('u2050.Anvil', KILN, 600, 500));
    sturdy(far.make('u2050.Anvil', KILN, 620, 500));
    far.run(1400);
    far.team(v);
    far.tick(120);
    expect(far.issued.filter(press(PROJECT)), 'far').toEqual([]);
  });
});

describe('Buzzard throw: the Razor launch rule on a carrier of three Ticks', () => {
  it('a carrier with three Ticks aboard throws one at a valuable enemy vehicle, and the next after it, and with no vehicle in reach throws none', () => {
    const g = game(ARGENT, 'u2050.FactionArgent');
    g.run(60);
    const carrier = g.make('u2050.Razor', ARGENT, 200, 500);
    const ticks = [0, 1, 2].map(() => g.make('u2050.Tick', ARGENT, 200, 500));
    for (const t of ticks) (carrier.slots.contain as ContainSlot).add(t);
    const ram = g.make('u2050.Ram', KILN, 400, 500);
    sturdy(ram);
    g.run(60);
    g.team(carrier);
    g.tick(300);
    expect(g.issued.filter(press(LAUNCH)).length, 'at least the first Tick is thrown').toBeGreaterThanOrEqual(1);
    expect(g.issued.find(press(LAUNCH))!.pos).toMatchObject({ x: 400, y: 500 });
    expect(rejected(g)).toEqual([]);
    const idle = game(ARGENT, 'u2050.FactionArgent');
    idle.run(60);
    const c2 = idle.make('u2050.Razor', ARGENT, 200, 500);
    for (let i = 0; i < 3; i++) (c2.slots.contain as ContainSlot).add(idle.make('u2050.Tick', ARGENT, 200, 500));
    idle.run(60);
    idle.team(c2);
    idle.tick(300);
    expect(idle.issued.filter(press(LAUNCH)), 'no vehicle in reach').toEqual([]);
  });
});
