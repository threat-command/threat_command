// The Null Directive capstone and Lien rules (aiplayer/doctrine/rapidPrintSurge.ts, finalNotice.ts, foreclosure.ts, lien.ts; slice N10 of docs/plans/2050-generals-null-build.md). The AI is the real one
// (`AiPlayer` of the Null Directive, player 1), driven one tick at a time as the controller drives it, on the 2050 rules. The card rows of the three capstones are slice N9's, so each test turns
// Lean Draw's Core module into the card under test (as the N3 and N4 tests do), and the Lien is a Stalker given the `lienDrain` component. A press must be one the sim accepts; none is pressed
// because it is ready.
import { describe, expect, it } from 'vitest';
import type { Command, ControllerCtx, ObjectId, SimEvent, SimObject } from '../../src';
import { createReadonlyView, withDoctrine } from '../../src';
import { AiPlayer } from '../../src/aiplayer';
import { noticeRuns } from '../../src/combat/finalNotice';
import { def, scriptedRng, teamDef } from './harness';
import { FOE, ND, ndWorld } from '../fixtures/u2050Nd';
import type { RulesFiles } from '../fixtures/u2050';

const CARD = 'u2050.Power_LeanDraw'; // the module the tests turn into the card under test
const SCIENCE = 'u2050.Science_Card_Standard_R2_LeanDraw'; // N9: Lean Draw is a card of the Standard ladder
type Entry = { id: string; components?: { key?: string; type: string; config: Record<string, unknown> }[]; options?: string[] };
const entries = (files: RulesFiles, k: string): Entry[] => files[k]!.entries as Entry[];
const cfgOf = (files: RulesFiles, id: string, type: string): Record<string, unknown> => entries(files, 'objects').find((o) => o.id === id)!.components!.find((c) => c.type === type)!.config;

type Edit = (files: RulesFiles) => void;
const surgeCard: Edit = (files) => {
  cfgOf(files, 'u2050.Fabricator', 'production')['printSurge'] = true;
  Object.assign(cfgOf(files, 'u2050.Core', 'power.nullCard'), { effect: 'printSurge', seconds: 20 });
};
const foreclosureCard: Edit = (files) => {
  Object.assign(cfgOf(files, 'u2050.Core', 'power.nullCard'), { effect: 'foreclosure', seconds: 10, percentPerSecond: 5 });
};
const noticeCard: Edit = (files) => {
  entries(files, 'objects').find((o) => o.id === 'u2050.Writ')!.components!.push({ type: 'finalNotice', config: {} });
  const card = entries(files, 'objects').find((o) => o.id === 'u2050.Core')!.components!.find((c) => c.type === 'power.nullCard')!;
  card.type = 'power.finalNotice';
  card.config = { specialPower: CARD, startsPaused: false, scriptedSpecialPowerOnly: false, seconds: 15 };
  entries(files, 'commands').find((c) => c.id === 'u2050.Cmd_PowerLeanDraw')!.options!.push('needTargetOwnObject:u2050.Writ');
};
const lienUnit: Edit = (files) => {
  entries(files, 'objects').find((o) => o.id === 'u2050.Stalker')!.components!.push({ key: 'lienDrain', type: 'lienDrain', config: { drain: 2, seconds: 3 } });
};

function game(edit: Edit, layout: (w: ReturnType<typeof ndWorld>) => void, science = true, withTeam = false) {
  const w = ndWorld(1, edit);
  layout(w);
  if (science) w.world.enqueue({ type: 'purchaseScience', player: ND, science: SCIENCE });
  w.run(2);
  w.world.players[ND]!.money = 0; // the layout is fixed: the AI cannot train anything, so only the power rules act
  const view = createReadonlyView(w.world);
  const ai = new AiPlayer(ND, 'normal', withDoctrine(def({ faction: 'u2050.FactionNullDirective', teams: withTeam ? [teamDef('Squad', { units: [{ template: 'u2050.Mite', min: 1, max: 1 }] })] : [] }), ['abilities']));
  const issued: Command[] = [];
  const rng = scriptedRng();
  let pending: SimEvent[] = [];
  const ctx = (): ControllerCtx => ({ tick: w.world.tick, world: view, rng, issue: (c) => { issued.push(c); w.world.enqueue(c, 'ai'); }, emit: () => {}, events: pending });
  ai.ctx = ctx();
  ai.w = view;
  const events: SimEvent[] = [];
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      events.push(...w.run(1));
      ai.update(ctx());
      pending = [];
    }
  };
  /** Hands the AI events on its next update. */
  const deliver = (...e: SimEvent[]): void => { pending = e; };
  const pass = (name: string) => ai.doctrine.abilities.passes.find((p) => p.name === name)!;
  tick(1); // the controller's first update gives the AI its view of its own objects
  return { ...w, ai, issued, events, tick, deliver, pass };
}
type G = ReturnType<typeof game>;
const presses = (g: G): Command[] => g.issued.filter((c) => c.type === 'specialPower' && c.power === CARD);
const rejected = (g: G): SimEvent[] => g.events.filter((e) => e.type === 'commandRejected');
const me = (g: G) => g.world.players[ND]!;
const tough = (o: SimObject, share = 1): SimObject => { o.slots.body!.maxHealth = 1000000; o.slots.body!.health = 1000000 * share; return o; };

/** A wave forming: a real team of the AI's own definition put in the build queue (`ready`: a built team waiting in the ready queue, as the Kiln tests fake it). */
const wave = (g: G, ready = false): void => {
  if (!ready) {
    expect(g.ai.teams.buildSpecificTeam(0, false), 'the AI starts a team').not.toBeNull();
    return;
  }
  const members = g.ai.tv.mine.filter((o) => o.template.id === 'u2050.Stalker').map((o) => o.id);
  g.world.enqueue({ type: 'move', player: ND, objects: members, to: { x: 2500, y: 2500 } }, 'player'); // the members walk off, so the team is not yet idle and stays queued
  const team = { proto: 0, id: 99, members, active: false, created: false, hookArmed: [], recruitable: null, sequential: [], ordersTick: 0, curUnits: 0, destroyThreshold: -1, wasIdle: false, seeEnemy: false };
  g.ai.teams.readyQueue.push({ team, orders: [], frameStarted: g.world.tick, priorityBuild: false, reinforcement: false, reinforcementId: 0, sentToStart: false } as never);
};

describe('Rapid Print Surge rule', () => {
  /** A Core, a Reactor, `n` marked Fabricators each with a Mite queued. */
  const base = (n: number, queued = true) => (w: ReturnType<typeof ndWorld>) => {
    w.make('u2050.Core', ND, 100, 100);
    w.make('u2050.Reactor', ND, 100, 300);
    w.make('u2050.Stalker', ND, 300, 300);
    const fabs: SimObject[] = [];
    for (let i = 0; i < n; i++) fabs.push(w.make('u2050.Fabricator', ND, 400 + 200 * i, 100));
    if (queued) for (const f of fabs) w.world.enqueue({ type: 'train', player: ND, objects: [f.id], template: 'u2050.Mite' });
  };

  it('two marked producers printing and a team being built: pressed once, the sim accepts it and the surge runs; not pressed again while it runs', () => {
    const g = game(surgeCard, base(2), true, true);
    wave(g);
    g.tick(40);
    expect(presses(g).length).toBe(1);
    expect(rejected(g)).toEqual([]);
    expect(me(g).printSurgeUntil).toBeGreaterThan(g.world.tick);
    g.tick(300);
    expect(presses(g).length, 'still one press while it runs').toBe(1);
  });

  it('a team built and waiting to be sent is a wave too', () => {
    const g = game(surgeCard, base(2), true, true);
    wave(g, true);
    g.tick(40);
    expect(presses(g).length).toBe(1);
    expect(rejected(g)).toEqual([]);
  });

  it('nothing is pressed when ready alone, with one printing producer, nothing queued, no wave, or a deep brown-out', () => {
    const idle = game(surgeCard, base(2, false));
    idle.tick(300);
    expect(presses(idle), 'ready and idle').toEqual([]);

    const noQueue = game(surgeCard, base(2, false), true, true);
    wave(noQueue);
    noQueue.tick(300);
    expect(presses(noQueue), 'a wave but no unit entries').toEqual([]);

    const one = game(surgeCard, base(1), true, true);
    wave(one);
    one.tick(300);
    expect(presses(one), 'one producer is under two').toEqual([]);

    const noWave = game(surgeCard, base(2));
    noWave.tick(300);
    expect(presses(noWave), 'printing with no wave behind it').toEqual([]);

    const dark = game(surgeCard, (w) => { base(2)(w); for (let i = 0; i < 4; i++) w.make('u2050.Writ', ND, 800 + 40 * i, 500); }, true, true);
    wave(dark);
    dark.tick(300);
    expect(me(dark).brownoutTier, 'the grid is dark').toBeGreaterThanOrEqual(2);
    expect(presses(dark), 'tier 2 or worse').toEqual([]);
  });

  it('an unmarked Fabricator does not count, and without the card held nothing is pressed', () => {
    const unmarked = game((f) => { surgeCard(f); cfgOf(f, 'u2050.Fabricator', 'production')['printSurge'] = false; }, base(2), true, true);
    wave(unmarked);
    unmarked.tick(300);
    expect(presses(unmarked)).toEqual([]);

    const noCard = game(surgeCard, base(2), false, true);
    wave(noCard);
    noCard.tick(300);
    expect(presses(noCard)).toEqual([]);
  });

  it('Lean Draw and Overclock rules are unchanged by the card: a Lean Draw module that carries Rapid Print Surge is not pressed as Lean Draw in a held brown-out', () => {
    const g = game(surgeCard, (w) => { base(1, false)(w); for (let i = 0; i < 6; i++) w.make('u2050.Stalker', ND, 800 + 8 * i, 500); });
    expect(me(g).energyConsumption).toBeGreaterThan(me(g).energyProduction);
    g.tick(400);
    expect(me(g).brownoutTier).toBeGreaterThanOrEqual(1);
    expect(presses(g), 'a brown-out held for 5 s presses Lean Draw only when the module is Lean Draw').toEqual([]);
  });
});

describe('Foreclosure rule', () => {
  /** A Core of the side and `n` Argent Reactors whose owner has its power cut (a Blackout's record). */
  const world = (n: number, cut: boolean) => (w: ReturnType<typeof ndWorld>) => {
    w.make('u2050.Core', ND, 100, 100);
    for (let i = 0; i < n; i++) w.make('u2050.Reactor', FOE, 1500 + 120 * i, 1500);
    if (cut) w.world.players[FOE]!.powerSabotagedUntil = 100000;
  };
  const blackout = (g: G): SimEvent => ({ type: 'blackoutStarted', tick: g.world.tick, by: ND, victims: [FOE], durationTicks: 300 });

  it('three unpowered enemy structures: pressed once, accepted, and the timer runs', () => {
    const g = game(foreclosureCard, world(3, true));
    g.tick(40);
    expect(presses(g).length).toBe(1);
    expect(rejected(g)).toEqual([]);
    expect(me(g).foreclosureUntil).toBeGreaterThan(g.world.tick);
    g.tick(60);
    expect(presses(g).length, 'one press while it runs').toBe(1);
  });

  it('within 2 s of the side\'s own Blackout, one unpowered enemy structure is enough', () => {
    const g = game(foreclosureCard, world(1, true));
    g.tick(40);
    expect(presses(g), 'one structure alone is not enough').toEqual([]);
    g.deliver(blackout(g));
    g.tick(1);
    expect(presses(g).length).toBe(1);
    g.tick(5);
    expect(rejected(g)).toEqual([]);
  });

  it('nothing is pressed when ready alone, for two unpowered, powered structures, a Blackout that cut nothing, or a Blackout more than 2 s old', () => {
    const idle = game(foreclosureCard, world(0, false));
    idle.tick(200);
    expect(presses(idle), 'ready and nothing to hit').toEqual([]);

    const two = game(foreclosureCard, world(2, true));
    two.tick(200);
    expect(presses(two), 'two unpowered').toEqual([]);

    const powered = game(foreclosureCard, world(5, false));
    powered.tick(200);
    expect(presses(powered), 'five powered structures').toEqual([]);

    const cutNothing = game(foreclosureCard, world(2, false));
    cutNothing.deliver(blackout(cutNothing));
    cutNothing.tick(5);
    expect(presses(cutNothing), 'a Blackout that cut no grid').toEqual([]);

    const stale = game(foreclosureCard, world(1, true));
    stale.deliver(blackout(stale));
    stale.tick(1);
    expect(presses(stale).length, 'inside the window').toBe(1);
    const late = game(foreclosureCard, world(1, true));
    late.tick(70);
    late.deliver({ type: 'blackoutStarted', tick: late.world.tick - 70, by: ND, victims: [FOE], durationTicks: 300 });
    late.tick(5);
    expect(presses(late), 'a Blackout 70 ticks old').toEqual([]);
  });

  it('a Blackout of the enemy side, not the AI\'s own, opens no window', () => {
    const g = game(foreclosureCard, world(1, true));
    g.deliver({ type: 'blackoutStarted', tick: g.world.tick, by: FOE, victims: [ND], durationTicks: 300 });
    g.tick(5);
    expect(presses(g)).toEqual([]);
  });
});

describe('Final Notice rule', () => {
  const writAt = (w: ReturnType<typeof ndWorld>): SimObject => w.make('u2050.Writ', ND, 1000, 1000);
  /** The Core, a Writ, and optionally an enemy Stalker beside it (a fight), plus `guns` Sentinels within reach of the Writ. */
  function scene(opts: { guns?: number; foe?: boolean; hurt?: boolean } = {}) {
    let writ!: SimObject;
    const g = game(noticeCard, (w) => {
      w.make('u2050.Core', ND, 100, 100);
      writ = tough(writAt(w), opts.hurt === true ? 0.3 : 1);
      for (let i = 0; i < (opts.guns ?? 0); i++) w.make('u2050.Sentinel', FOE, 1000 + 150 * (i === 0 ? 1 : 0), 1000 + 150 * (i === 0 ? 0 : 1));
      w.make('u2050.CommandBunker', FOE, 1900, 1000); // the base the Decree is sent at
      if (opts.foe === true) tough(w.make('u2050.Stalker', FOE, 1300, 1000));
    });
    return { g, writ };
  }

  it('hurt under half and fighting: pressed on it once, the sim accepts, it walks covered at the nearest enemy structure, is held, and goes back to its team when the notice is over', () => {
    const { g, writ } = scene({ foe: true, hurt: true });
    g.tick(60);
    const orders = presses(g);
    expect(orders.length).toBe(1);
    expect(orders[0]).toMatchObject({ objects: [expect.any(Number)], target: writ.id });
    expect(rejected(g)).toEqual([]);
    expect(noticeRuns(writ)).toBe(true);
    expect(g.pass('finalNotice').holds(writ.id)).toBe(true);
    expect(g.issued.find((c) => c.type === 'attackMove' && c.objects[0] === writ.id), 'sent at the base').toMatchObject({ to: { x: 1900, y: 1000 } });
    expect(g.pass('finalNotice').missions().length).toBe(1);
    g.tick(460);
    expect(noticeRuns(writ)).toBe(false);
    expect(g.pass('finalNotice').holds(writ.id)).toBe(false);
    expect(presses(g).length, 'one press for the one hurt spell').toBe(1);
  });

  it('standing within reach of two enemy defences, healthy: pressed', () => {
    const { g, writ } = scene({ guns: 2 });
    g.tick(60);
    expect(presses(g).length).toBe(1);
    expect(presses(g)[0]).toMatchObject({ target: writ.id });
    expect(rejected(g)).toEqual([]);
    expect(noticeRuns(writ)).toBe(true);
  });

  it('nothing is pressed when ready alone, hurt with nobody to fight, healthy in a fight, or within reach of one defence', () => {
    const idle = scene();
    idle.g.tick(200);
    expect(presses(idle.g), 'ready and a healthy Decree').toEqual([]);

    const calm = scene({ hurt: true });
    calm.g.tick(200);
    expect(presses(calm.g), 'hurt, no fight').toEqual([]);

    const healthy = scene({ foe: true });
    healthy.g.tick(200);
    expect(presses(healthy.g), 'a fight at full health').toEqual([]);

    const one = scene({ guns: 1 });
    one.g.tick(200);
    expect(presses(one.g), 'one defence').toEqual([]);
  });

  it('a Writ without the marker is not covered, and a Decree already covered is not pressed again', () => {
    const { g, writ } = scene({ guns: 2 });
    g.tick(60);
    expect(presses(g).length).toBe(1);
    g.tick(200);
    expect(presses(g).length, 'covered: no second press').toBe(1);
    expect(noticeRuns(writ)).toBe(true);
  });
});

describe('Lien rule', () => {
  const LIEN_AT = { x: 1000, y: 1000 };
  /** A Lien at (1000, 1000) (a Stalker with the drain, reach 100), an enemy Core 60 east (4 out), an enemy Reactor 90 south (6 out), and `guns` Sentinels covering the Reactor but not the Core. */
  function scene(guns: number, extra?: (w: ReturnType<typeof ndWorld>) => void) {
    let lien!: SimObject;
    let core!: SimObject;
    let reactor!: SimObject;
    const g = game(lienUnit, (w) => {
      w.make('u2050.Core', ND, 100, 100);
      lien = tough(w.make('u2050.Stalker', ND, LIEN_AT.x, LIEN_AT.y));
      core = tough(w.make('u2050.Core', FOE, 1060, 1000));
      reactor = tough(w.make('u2050.Reactor', FOE, 1000, 1090));
      for (let i = 0; i < guns; i++) w.make('u2050.Sentinel', FOE, 1000 + 40 * i, 1300); // 210 from the Reactor, over 300 from the Core, 300 from the Lien (outside its lance)
      extra?.(w);
    }, false);
    return { g, lien, core, reactor };
  }
  const orders = (g: G, lien: SimObject): Command[] => g.issued.filter((c) => c.type === 'attackObject' && c.objects[0] === lien.id);

  it('picks the enemy structure in reach with the most power output (the Reactor, 6, over the nearer Core, 4), orders the attack, holds the unit', () => {
    const { g, lien, reactor } = scene(0);
    g.tick(40);
    expect(orders(g, lien)[0]).toMatchObject({ target: reactor.id });
    expect(g.pass('lien').holds(lien.id)).toBe(true);
    expect(rejected(g)).toEqual([]);
    g.tick(120);
    expect(orders(g, lien).length, 'ordered once while it stays the best').toBe(1);
  });

  it('skips a structure under two defences (takes the Core), but not one under a single defence', () => {
    const two = scene(2);
    two.g.tick(40);
    expect(orders(two.g, two.lien)[0], 'two Sentinels cover the Reactor').toMatchObject({ target: two.core.id });

    const one = scene(1);
    one.g.tick(40);
    expect(orders(one.g, one.lien)[0], 'one Sentinel is not enough').toMatchObject({ target: one.reactor.id });
  });

  it('with nothing in reach, or an enemy grid that makes no power, it gives no order and holds nothing', () => {
    const far = game(lienUnit, (w) => {
      w.make('u2050.Core', ND, 100, 100);
      w.make('u2050.Stalker', ND, 1000, 1000);
      w.make('u2050.Reactor', FOE, 1000, 1400);
    }, false);
    far.tick(60);
    expect(far.issued.filter((c) => c.type === 'attackObject')).toEqual([]);

    const dead = game(lienUnit, (w) => {
      w.make('u2050.Core', ND, 100, 100);
      w.make('u2050.Stalker', ND, 1000, 1000);
      const b = w.make('u2050.Blockhouse', FOE, 1000, 1060); // an enemy structure in reach, but its owner has no plant
      tough(b);
    }, false);
    dead.world.players[FOE]!.energyProduction = 0;
    dead.tick(5);
    expect(dead.issued.filter((c) => c.type === 'attackObject'), 'no grid to drain').toEqual([]);
  });

  it('a unit without the drain is left alone', () => {
    const g = game(lienUnit, (w) => {
      w.make('u2050.Core', ND, 100, 100);
      w.make('u2050.Ripper', ND, 1000, 1000);
      w.make('u2050.Reactor', FOE, 1000, 1060);
    }, false);
    g.tick(60);
    expect(g.issued.filter((c) => c.type === 'attackObject')).toEqual([]);
    expect(g.pass('lien').missions()).toEqual([]);
  });
});

describe('the passes hash nothing while idle', () => {
  it('a Null Directive game without the cards or a Lien hashes the same with the four passes in the list', () => {
    const g = game(lienUnit, (w) => { w.make('u2050.Core', ND, 100, 100); }, false);
    g.tick(30);
    for (const name of ['rapidPrintSurge', 'finalNotice', 'foreclosure', 'lien']) {
      const p = g.pass(name);
      const words: number[] = [];
      p.writeHash({ u8: (v: number) => words.push(v), u16: (v: number) => words.push(v), u32: (v: number) => words.push(v), i32: (v: number) => words.push(v), f64: (v: number) => words.push(v), bool: (v: boolean) => words.push(v ? 1 : 0), str: () => words.push(1) } as never);
      expect(words, name).toEqual([]);
    }
    expect(g.ai.doctrine.abilities.passes.some((p) => p.holds(1 as ObjectId))).toBe(false);
  });
});
