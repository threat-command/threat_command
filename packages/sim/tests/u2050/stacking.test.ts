// solar.io, 2026-12-12: "Multiple units should not occupy the exact same spot. For example, argent mantis will sit in the exact same spot when created. Then, when an enemy fires they all get
// damage at the same time." Every way a 2050 unit can come to rest beside another one is run here on the committed ruleset (content/packs/u2050-rules), the real engine parts and a flat
// map, and no two units may end up closer than their bodies allow (`fixtures/stacking.ts` says how that is read). The first four groups were stacked before the fix (each test is a case
// that failed on the base); the last group is the ways that were checked and found clean, kept so they stay so.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';
import { stackedPairs } from '../fixtures/stacking';

const ARGENT = 1;
const KILN = 2;
const FRAY = 3;

const unitsOf = (w: U2050World, template: string, owner?: number): SimObject[] =>
  w.world.objects().filter((o) => o.template.id === `u2050.${template}` && (owner === undefined || o.owner === owner));

/** A producer with the power plants and Ops Center the Argent air buildings need, then `count` of `unit` queued at it (with a rally point when given). */
function produce(w: U2050World, producer: string, unit: string, count: number, rally?: { x: number; y: number }): SimObject {
  for (const [t, x, y] of [['FusionPlant', 300, 300], ['FusionPlant', 400, 300], ['OpsCenter', 300, 500]] as const) w.make(`u2050.${t}`, ARGENT, x, y);
  const p = w.make(`u2050.${producer}`, ARGENT, 600, 600);
  w.run(30);
  if (rally !== undefined) w.world.enqueue({ type: 'setRally', player: ARGENT, objects: [p.id], to: rally }, 'ai');
  w.run(2);
  for (let i = 0; i < count; i++) w.world.enqueue({ type: 'train', player: ARGENT, objects: [p.id], template: `u2050.${unit}` }, 'ai');
  return p;
}

const RALLY = { x: 1100, y: 900 };

describe('aircraft come out of their producer onto spots of their own', () => {
  // Without a rally point a Mantis or a Bison stays over its own pad spot (four spots, 21 to 36 apart, on the plates of the building's top since the 2026-12-13 look pass: they were 42 and
  // 62 apart round it, in the air beside the building): those are the airfield's and are left as they are (a Bison is 72 long, so the pad is closer than its body, which the brief leaves alone). The Ferry has no pad and stacked both ways.
  for (const [producer, unit, count] of [['FlightDeck', 'Mantis', 4], ['Airstrip', 'Bison', 4]] as const) {
    it(`${count} ${unit} from the ${producer} without a rally point keep four separate pad spots`, () => {
      const w = u2050World(5);
      produce(w, producer, unit, count);
      w.run(2400);
      const made = unitsOf(w, unit);
      expect(made.length).toBe(count);
      for (const m of made) expect(Math.hypot(m.pos.x - 600, m.pos.y - 600), `${unit} ${m.id} hangs over the pad`).toBeLessThan(45);
      expect(new Set(made.map((m) => `${Math.round(m.pos.x)},${Math.round(m.pos.y)}`)).size).toBe(4);
      for (let i = 0; i < made.length; i++) for (let j = i + 1; j < made.length; j++) expect(Math.hypot(made[i]!.pos.x - made[j]!.pos.x, made[i]!.pos.y - made[j]!.pos.y)).toBeGreaterThan(20);
    });
  }

  for (const [producer, unit, count, rally] of [['FlightDeck', 'Mantis', 4, true], ['Airstrip', 'Bison', 4, true], ['Depot', 'Ferry', 5, false], ['Depot', 'Ferry', 5, true]] as const) {
    it(`${count} ${unit} from the ${producer} ${rally ? 'with a rally point' : 'without one'} rest on separate spots`, () => {
      const w = u2050World(5);
      produce(w, producer, unit, count, rally ? RALLY : undefined);
      w.run(3400); // the fifth Ferry leaves the Depot at about 2300 and needs a while to settle
      const made = unitsOf(w, unit);
      expect(made.length).toBeGreaterThanOrEqual(count); // the Depot also starts with a Ferry of its own
      expect(stackedPairs(made)).toEqual([]);
      if (rally && unit !== 'Ferry') for (const m of made) expect(Math.hypot(m.pos.x - RALLY.x, m.pos.y - RALLY.y), `${unit} ${m.id} is near the rally point`).toBeLessThan(260);
    });
  }

  for (const [producer, unit] of [['FlightDeck', 'Comet'], ['FlightDeck', 'Shade'], ['FlightDeck', 'Shrike'], ['Airstrip', 'Flint']] as const) {
    it(`${unit}s parked on the ${producer} pads keep their pad spots, rally point or not`, () => {
      const w = u2050World(5);
      produce(w, producer, unit, 4, RALLY);
      w.run(2400);
      const made = unitsOf(w, unit);
      expect(made.length).toBe(4);
      expect(stackedPairs(made)).toEqual([]);
      for (const m of made) expect(Math.hypot(m.pos.x - 600, m.pos.y - 600), `${unit} ${m.id} stays on the pad`).toBeLessThan(60);
    });
  }
});

describe('aircraft sent to one point hold separate spots there', () => {
  // six from one spot, and six from a line (they reach the point at different times); the order is a plain move and an attack-move
  for (const template of ['Mantis', 'Bison', 'Ferry']) {
    for (const [scattered, order] of [[false, 'move'], [true, 'move'], [false, 'attackMove']] as const) {
      it(`${template} x6 ordered to one point by ${order}${scattered ? ' from a line' : ''} come to rest apart`, () => {
        const w = u2050World(5);
        const air = Array.from({ length: 6 }, (_, i) => w.make(`u2050.${template}`, ARGENT, 500 + (scattered ? 90 * i : 0), 500 + (scattered ? 90 * (i % 2) : 0)));
        w.world.enqueue({ type: order, player: ARGENT, objects: air.map((a) => a.id), to: { x: 1500, y: 1500 } });
        w.run(900);
        for (const a of air) expect(Math.hypot(a.pos.x - 1500, a.pos.y - 1500), `${template} ${a.id} came to the point`).toBeLessThan(260);
        expect(stackedPairs(air)).toEqual([]);
      });
    }
  }

  it('an aircraft sent to a spot another one already hangs at takes the place beside it', () => {
    const w = u2050World(5);
    const first = w.make('u2050.Mantis', ARGENT, 500, 500);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [first.id], to: { x: 1000, y: 1000 } });
    w.run(450);
    const second = w.make('u2050.Mantis', ARGENT, 500, 500);
    w.world.enqueue({ type: 'move', player: ARGENT, objects: [second.id], to: { x: 1000, y: 1000 } });
    w.run(450);
    expect(Math.hypot(first.pos.x - 1000, first.pos.y - 1000)).toBeLessThan(15); // the first keeps the point itself
    expect(stackedPairs([first, second])).toEqual([]);
  });

  // a jet cannot hover: it holds a point by circling it, so the spots are a circle apart and no two ever cross (every 30 ticks for 20 s is sampled)
  for (const template of ['Comet', 'Shade', 'Shrike', 'Flint']) {
    for (const scattered of [false, true]) {
      it(`${template} x6 ordered to one point${scattered ? ' from a line' : ''} circle apart and never pass through one another`, () => {
        const w = u2050World(5);
        const jets = Array.from({ length: 6 }, (_, i) => w.make(`u2050.${template}`, ARGENT, 500 + (scattered ? 90 * i : 0), 500 + (scattered ? 90 * (i % 2) : 0)));
        w.world.enqueue({ type: 'move', player: ARGENT, objects: jets.map((j) => j.id), to: { x: 1500, y: 1500 } });
        w.run(300);
        const seen: { tick: number; pairs: unknown[] }[] = [];
        for (let k = 0; k < 20; k++) {
          w.run(30);
          const pairs = stackedPairs(jets);
          if (pairs.length > 0) seen.push({ tick: w.world.tick, pairs });
        }
        expect(seen).toEqual([]);
      });
    }
  }
});

describe('units an ability makes are set down on spots of their own', () => {
  /** The `power` pressed from `host` (with the science it asks for) at a point or a target, and the `unit`s that stand five ticks later. */
  function cast(owner: number, host: string, power: string, sciences: string[], aim: (w: U2050World) => object, unit: string): SimObject[] {
    const w = u2050World(5);
    const h = w.make(`u2050.${host}`, owner, 300, 300);
    for (const s of sciences) w.world.players[owner]!.sciences.add(`u2050.${s}`);
    w.run(6000);
    const before = new Set(w.world.objects().map((o) => o.id));
    w.world.enqueue({ type: 'specialPower', player: owner, objects: [h.id], power: `u2050.${power}`, ...aim(w) } as never);
    w.run(5);
    expect(w.events.filter((e) => e.type === 'commandRejected')).toEqual([]);
    return w.world.objects().filter((o) => !before.has(o.id) && o.template.id === `u2050.${unit}`);
  }

  it('Conscription: the four Levies stand apart', () => {
    const levies = cast(KILN, 'CommandBunker', 'Power_Conscription', ['Science_Conscription'], (w) => ({ target: w.make('u2050.DrillYard', KILN, 1500, 300).id }), 'Levy');
    expect(levies.length).toBe(4);
    expect(stackedPairs(levies)).toEqual([]);
  });

  it('Relay Drop: the two Kites hang apart', () => {
    const kites = cast(ARGENT, 'CommandHub', 'Power_RelayDrop', ['Science_RelayDrop'], () => ({ pos: { x: 1500, y: 1500 } }), 'Kite');
    expect(kites.length).toBe(2);
    expect(stackedPairs(kites)).toEqual([]);
  });

  it('Ghost Army: the ten Ghosts appear apart (they have no collision, so the spread must not rely on it)', () => {
    const ghosts = cast(FRAY, 'Hideout', 'Power_GhostArmy', ['Science_GhostArmy'], () => ({ pos: { x: 1500, y: 1500 } }), 'Ghost');
    expect(ghosts.length).toBe(10);
    expect(stackedPairs(ghosts)).toEqual([]);
  });
});

describe('drones keep apart when they come home to their master', () => {
  it('the four drones of a Conductor that went out to a target and was stopped hang apart, for twelve seeds', () => {
    const crowded: { seed: number; pairs: unknown[] }[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const w = u2050World(seed);
      const conductor = w.make('u2050.Conductor', ARGENT, 1000, 1000);
      const target = w.make('u2050.Depot', KILN, 1150, 1000);
      target.slots.body!.maxHealth = 1e9;
      target.slots.body!.health = 1e9;
      w.world.enqueue({ type: 'attackObject', player: ARGENT, objects: [conductor.id], target: target.id });
      w.run(240);
      w.world.enqueue({ type: 'stop', player: ARGENT, objects: [conductor.id] });
      w.run(600);
      const drones = unitsOf(w, 'SwarmDrone');
      expect(drones.length, `seed ${seed} has its four drones`).toBe(4);
      const pairs = stackedPairs(drones);
      if (pairs.length > 0) crowded.push({ seed, pairs });
    }
    expect(crowded).toEqual([]);
  });
});

describe('ways that were checked and did not stack (kept so)', () => {
  for (const [producer, unit] of [['Camp', 'Barb'], ['DrillYard', 'Levy'], ['Foundry', 'Dart'], ['AssemblyPlant', 'Ram'], ['CommandHub', 'Mason'], ['Intake', 'Tote']] as const) {
    for (const rally of [false, true]) {
      it(`${unit}s from the ${producer} ${rally ? 'at a rally point' : 'at the exit'} stand apart`, () => {
        const w = u2050World(5);
        produce(w, producer, unit, 4, rally ? RALLY : undefined);
        w.run(2400);
        const made = unitsOf(w, unit);
        expect(made.length).toBeGreaterThanOrEqual(4);
        expect(stackedPairs(made)).toEqual([]);
      });
    }
  }

  for (const template of ['Levy', 'Anvil', 'Sabre', 'Hauler']) {
    it(`${template} x6 ordered to one point (from one spot, and from a line) stand apart`, () => {
      for (const scattered of [false, true]) {
        const w = u2050World(5);
        const us = Array.from({ length: 6 }, (_, i) => w.make(`u2050.${template}`, ARGENT, 500 + (scattered ? 90 * i : 0), 500 + (scattered ? 90 * (i % 2) : 0)));
        w.world.enqueue({ type: 'move', player: ARGENT, objects: us.map((u) => u.id), to: { x: 1500, y: 1500 } });
        w.run(1800);
        for (const u of us) expect(Math.hypot(u.pos.x - 1500, u.pos.y - 1500), `${template} ${u.id} came to the point`).toBeLessThan(160);
        expect(stackedPairs(us)).toEqual([]);
      }
    });
  }

  // a container's passengers come out onto separate spots, all at once (evacuate) or one at a time (exit)
  for (const [container, passenger, n] of [['Ark', 'Levy', 6], ['Bandit', 'Levy', 2], ['Blockhouse', 'Levy', 5], ['CommandHub', 'Cipher', 6], ['Core', 'Mite', 6], ['Dart', 'Levy', 3], ['Hive', 'Levy', 6], ['Mender', 'Levy', 3], ['WarRig', 'Levy', 5]] as const) {
    for (const how of ['evacuate', 'exit'] as const) {
      it(`${n} ${passenger}s leave a ${container} (${how}) onto separate spots`, () => {
        const w = u2050World(5);
        const c = w.make(`u2050.${container}`, ARGENT, 1000, 1000);
        const riders = Array.from({ length: n }, (_, i) => w.make(`u2050.${passenger}`, ARGENT, 1000 + 20 * i, 1060));
        w.world.enqueue({ type: 'enter', player: ARGENT, objects: riders.map((r) => r.id), target: c.id });
        w.run(600);
        expect(riders.filter((r) => r.containedBy !== null).length).toBe(n);
        if (how === 'evacuate') w.world.enqueue({ type: 'evacuate', player: ARGENT, objects: [c.id] } as never);
        else for (const r of riders) w.world.enqueue({ type: 'exit', player: ARGENT, objects: [c.id], passenger: r.id } as never);
        w.run(900);
        expect(riders.filter((r) => r.containedBy === null).length).toBe(n);
        expect(stackedPairs(riders)).toEqual([]);
      });
    }
  }

  it('the Recall power puts six units of each ground kind down apart', () => {
    for (const template of ['Levy', 'Anvil', 'Sabre', 'Hauler']) {
      const w = u2050World(5);
      w.world.players[ARGENT]!.sciences.add('u2050.Science_Recall');
      w.make('u2050.CommandHub', ARGENT, 400, 300);
      w.run(2800);
      const us = Array.from({ length: 6 }, (_, i) => w.make(`u2050.${template}`, ARGENT, 1500 + 60 * i, 1200));
      w.world.enqueue({ type: 'specialPowerShortcut', player: ARGENT, power: 'u2050.Power_Recall', objs: us.map((u) => u.id) } as never);
      w.run(3);
      expect(us.every((u) => Math.hypot(u.pos.x - 400, u.pos.y - 300) < 200), `${template}s were recalled`).toBe(true);
      expect(stackedPairs(us)).toEqual([]);
    }
  });

  it("the Mender's Recall puts its three Levies down apart", () => {
    const w = u2050World(5);
    w.make('u2050.MusterPoint', ARGENT, 300, 300);
    const mender = w.make('u2050.Mender', ARGENT, 1500, 1500);
    const levies = Array.from({ length: 3 }, (_, i) => w.make('u2050.Levy', ARGENT, 1500 + 20 * i, 1560));
    w.world.enqueue({ type: 'enter', player: ARGENT, objects: levies.map((l) => l.id), target: mender.id });
    w.run(3000);
    w.world.enqueue({ type: 'specialPower', player: ARGENT, objects: [mender.id], power: 'u2050.Ability_MenderRecall' } as never);
    w.run(10);
    expect(levies.every((l) => Math.hypot(l.pos.x - 300, l.pos.y - 300) < 200)).toBe(true);
    expect(stackedPairs(levies)).toEqual([]);
  });

  for (const [unit, power, owner] of [['Nomad', 'Ability_NomadJetPack', FRAY], ['Skitter', 'Ability_SkitterHop', KILN]] as const) {
    it(`four ${unit}s sent to one point by ${power} land apart`, () => {
      const w = u2050World(5);
      const us = Array.from({ length: 4 }, (_, i) => w.make(`u2050.${unit}`, owner, 1000 + 40 * i, 1000));
      w.run(4000);
      for (const u of us) w.world.enqueue({ type: 'specialPower', player: owner, objects: [u.id], power: `u2050.${power}`, pos: { x: 1100, y: 1100 } } as never);
      w.run(300);
      expect(us.every((u) => Math.hypot(u.pos.x - 1100, u.pos.y - 1100) < 120)).toBe(true);
      expect(stackedPairs(us)).toEqual([]);
    });
  }

  it("the Razors' three Ticks launched at one point land apart", () => {
    const w = u2050World(5);
    const razors = Array.from({ length: 3 }, (_, i) => w.make('u2050.Razor', KILN, 1000 + 60 * i, 1000));
    const ticks = razors.map((r, i) => w.make('u2050.Tick', KILN, 1000 + 60 * i, 1050));
    ticks.forEach((t, i) => w.world.enqueue({ type: 'enter', player: KILN, objects: [t.id], target: razors[i]!.id }));
    w.run(500);
    for (const r of razors) w.world.enqueue({ type: 'specialPower', player: KILN, objects: [r.id], power: 'u2050.Ability_RazorLaunch', pos: { x: 1100, y: 1100 } } as never);
    w.run(400);
    expect(ticks.every((t) => t.containedBy === null && Math.hypot(t.pos.x - 1100, t.pos.y - 1100) < 120)).toBe(true);
    expect(stackedPairs(ticks)).toEqual([]);
  });
});
