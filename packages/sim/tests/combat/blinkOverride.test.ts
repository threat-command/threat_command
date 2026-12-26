// `blink` and `override` (FI-6a-7, docs/components/blink-override.md), `teleportTo` and the override ledger, on the real 2050 content. The two scenarios `wraith-blink` and `wraith-override` pin the
// behaviour end to end (and a checkpoint inside the Override); these tests pin what a scenario cannot reach: the gate, the verdicts, the ledger's edges (an original owner defeated, a target that
// dies, a caster that dies, a second press), the Mesh sweep on both owners, the garrison put out, the partition move and the RNG stream.
import { describe, expect, it } from 'vitest';
import type { CommandDef, SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { overridesOf, startOverride } from '../../src/combat/override';
import { partsU2050 } from '../../src/parts/u2050';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { legalSpot, teleportTo } from '../../src/spatial/teleport';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const BLINK = 'u2050.Ability_WraithBlink';
const OVERRIDE = 'u2050.Ability_WraithOverride';
/** Override's reload is 60 s (1800 ticks); Blink's is 20 s. */
const READY = 1801;
const bonus = (o: SimObject): readonly string[] => (o.slots.weapons as unknown as { bonusConditions(): readonly string[] }).bonusConditions();
const rejects = (w: U2050World): number => w.events.filter((e) => e.type === 'commandRejected').length;

function press(w: U2050World, o: SimObject, power: string, to: { obj: number } | { pos: { x: number; y: number } }): boolean {
  const before = rejects(w);
  w.world.enqueue({ type: 'specialPower', player: o.owner, objects: [o.id], power, ...('obj' in to ? { target: to.obj } : { pos: to.pos }) } as never);
  w.run(2);
  return rejects(w) === before;
}
const button = (w: U2050World, o: SimObject, power: string): CommandDef => powerButton(w.world, o, power) as CommandDef;
const verdict = (w: U2050World, o: SimObject, power: string, target: { obj?: number; pos?: { x: number; y: number } }): string | null => powerTargetVerdict(w.world, o.owner, button(w, o, power), target, o);

/** A world at the tick both powers are ready, with a Wraith for player 1 at (500, 500). */
function ready(extra?: (w: U2050World, wraith: SimObject) => void): { w: U2050World; wraith: SimObject } {
  const w = u2050World(5);
  const wraith = w.make('u2050.Wraith', 1, 500, 500);
  extra?.(w, wraith);
  w.run(READY);
  return { w, wraith };
}

describe('the gate', () => {
  it('the 2050 content registers both factories; a ruleset without the components registers neither', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toEqual(expect.arrayContaining(['blink', 'override']));
    const files = loadU2050Files();
    const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
    for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'blink' && c.type !== 'override');
    expect(types(compileContent(rulesetFromFiles(files)))).not.toEqual(expect.arrayContaining(['blink']));
    expect(types(compileContent(rulesetFromFiles(files)))).not.toEqual(expect.arrayContaining(['override']));
  });
});

describe('teleportTo', () => {
  it('moves the object at once: the partition finds it at the new place only, its order is cancelled and `teleported` is told', () => {
    const w = u2050World(5);
    const ram = w.make('u2050.Ram', 2, 100, 100);
    w.world.enqueue({ type: 'move', player: 2, objects: [ram.id], to: { x: 250, y: 100 } } as never);
    w.run(5);
    expect(ram.slots.ai!.goal().kind).toBe('move');
    teleportTo(w.world, ram, { x: 200, y: 200 });
    expect([ram.pos.x, ram.pos.y]).toEqual([200, 200]);
    const near = (x: number, y: number): number[] => w.world.services.partition.inRange({ x, y, z: 0 }, 5, 'center2d').map((o) => o.id);
    expect(near(200, 200)).toContain(ram.id);
    expect(near(100, 100)).not.toContain(ram.id);
    expect(ram.slots.ai!.goal().kind).toBe('idle');
    const told = w.run(1).filter((e) => e.type === 'teleported');
    expect(told).toEqual([{ type: 'teleported', tick: expect.any(Number), id: ram.id, from: { x: expect.any(Number), y: expect.any(Number) }, to: { x: 200, y: 200 } }]);
  });

  it('legalSpot takes the exact point or nothing: off the map and on another object are null', () => {
    const w = u2050World(5);
    const wraith = w.make('u2050.Wraith', 1, 100, 100);
    w.make('u2050.Blockhouse', 2, 200, 100);
    expect(legalSpot(w.world, wraith, { x: 150, y: 100 })).toEqual({ x: 150, y: 100, z: 0 });
    expect(legalSpot(w.world, wraith, { x: 200, y: 100 })).toBeNull(); // on the Blockhouse
    expect(legalSpot(w.world, wraith, { x: -5, y: 100 })).toBeNull();
    expect(legalSpot(w.world, wraith, { x: 100, y: 1e9 })).toBeNull();
  });
});

describe('blink', () => {
  it('goes to a visible, standable point within 200 and is refused at 260, off the map and onto an object; a refused blink does not start the reload', () => {
    const { w, wraith } = ready((x) => x.make('u2050.Blockhouse', 2, 560, 560));
    expect(verdict(w, wraith, BLINK, { pos: { x: 660, y: 500 } })).toBeNull();
    expect(verdict(w, wraith, BLINK, { pos: { x: 760, y: 500 } })).toBe('invalidTarget'); // 260 away
    expect(verdict(w, wraith, BLINK, { pos: { x: 560, y: 560 } })).toBe('invalidTarget'); // on the Blockhouse
    expect(verdict(w, wraith, BLINK, { pos: { x: -40, y: 500 } })).toBe('invalidTarget'); // off the map
    expect(press(w, wraith, BLINK, { pos: { x: 760, y: 500 } })).toBe(false);
    expect([wraith.pos.x, wraith.pos.y]).toEqual([500, 500]);
    expect(press(w, wraith, BLINK, { pos: { x: 660, y: 500 } })).toBe(true); // still ready: the refusal cost nothing
    expect([wraith.pos.x, wraith.pos.y]).toEqual([660, 500]);
    expect(press(w, wraith, BLINK, { pos: { x: 600, y: 500 } })).toBe(false); // the 20 s reload has started
  });

  it('a point in range is always seen on the open map: the one a shroud would hide (198 away, past the sight of 180) is allowed', () => {
    const { w, wraith } = ready();
    const far = { x: 640, y: 640 }; // 198 away, inside the range of 200
    const size = w.world.vision.cellSize;
    const lo = w.world.map.extent.lo;
    expect(w.world.vision.cell(1, Math.floor((far.x - lo.x) / size), Math.floor((far.y - lo.y) / size))).toBe('clear'); // no fog: every cell is clear
    expect(legalSpot(w.world, wraith, far)).not.toBeNull();
    expect(verdict(w, wraith, BLINK, { pos: far })).toBeNull();
    expect(press(w, wraith, BLINK, { pos: far })).toBe(true);
  });
});

describe('override', () => {
  it('takes a finished enemy defence in range: a wall, a superweapon, an own, a far, an unfinished and a neutral object are all refused', () => {
    const { w, wraith } = ready();
    const bh = w.make('u2050.Blockhouse', 2, 600, 500);
    const wall = w.make('u2050.KilnWall', 2, 600, 540);
    const silo = w.make('u2050.FusionSilo', 2, 600, 460);
    const own = w.make('u2050.Blockhouse', 1, 560, 500);
    const far = w.make('u2050.Blockhouse', 2, 800, 500);
    const neutral = w.make('u2050.Blockhouse', 0, 560, 560);
    const young = w.world.create('u2050.Blockhouse', 2, { x: 540, y: 460, z: 0 }, 0, { underConstruction: true });
    expect(verdict(w, wraith, OVERRIDE, { obj: bh.id })).toBeNull();
    expect(verdict(w, wraith, OVERRIDE, { obj: wall.id })).toBe('invalidTarget'); // a wall
    expect(verdict(w, wraith, OVERRIDE, { obj: silo.id })).toBe('invalidTarget'); // a superweapon
    expect(verdict(w, wraith, OVERRIDE, { obj: own.id })).toBe('invalidTarget'); // its own
    expect(verdict(w, wraith, OVERRIDE, { obj: far.id })).toBe('invalidTarget'); // 300 away
    expect(verdict(w, wraith, OVERRIDE, { obj: neutral.id })).toBe('invalidTarget'); // neutral
    expect(verdict(w, wraith, OVERRIDE, { obj: young.id })).toBe('invalidTarget'); // not finished
    expect(verdict(w, wraith, OVERRIDE, { pos: { x: 600, y: 500 } })).toBe('invalidTarget'); // an object power takes an object
  });

  it('changes the owner for exactly 20 seconds, then back: the ledger holds {target, original, until} and a second press on it is refused', () => {
    const { w, wraith } = ready();
    const bh = w.make('u2050.Blockhouse', 2, 600, 500);
    w.run(1);
    const start = w.world.tick;
    expect(press(w, wraith, OVERRIDE, { obj: bh.id })).toBe(true);
    const ledger = overridesOf(w.world)!;
    expect(bh.owner).toBe(1);
    expect(ledger.size).toBe(1);
    expect(ledger.of(bh.id)).toMatchObject({ original: 2, by: 1, until: start + 1 + 600 });
    expect(verdict(w, wraith, OVERRIDE, { obj: bh.id })).toBe('invalidTarget'); // turned already (and its owner is its own)
    const owners: number[] = [];
    for (let i = 0; i < 620; i++) {
      w.run(1);
      owners.push(bh.owner);
    }
    const flip = owners.indexOf(2);
    expect(flip).toBeGreaterThan(590);
    expect(flip).toBeLessThan(605);
    expect(ledger.size).toBe(0);
    const told = w.events.filter((e) => e.type === 'ownerChanged' && e.id === bh.id).map((e) => (e.type === 'ownerChanged' ? [e.from, e.to, e.reason] : []));
    expect(told).toEqual([[2, 1, 'override'], [1, 2, 'revert']]);
  });

  it('the turned defence draws on its new owner\'s power for those 20 seconds and on its old owner\'s again after', () => {
    const { w, wraith } = ready();
    const sentinel = w.make('u2050.RailBattery', 2, 600, 500);
    const energy = (p: number): number => w.world.players[p]!.energyConsumption;
    w.run(1);
    const before = [energy(1), energy(2)];
    expect(before[1]!).toBeGreaterThan(0);
    expect(press(w, wraith, OVERRIDE, { obj: sentinel.id })).toBe(true);
    expect(energy(1)).toBe(before[0]! + before[1]!);
    expect(energy(2)).toBe(0);
    w.run(620);
    expect([energy(1), energy(2)]).toEqual(before);
  });

  it('puts out the occupants that fought for the old owner and cancels what the defence was building', () => {
    const { w, wraith } = ready();
    const bh = w.make('u2050.Blockhouse', 2, 600, 500);
    const rider = w.make('u2050.Levy', 2, 590, 500);
    expect(bh.slots.contain!.add(rider)).toBe(true);
    expect(bh.slots.contain!.used()).toBe(1);
    expect(press(w, wraith, OVERRIDE, { obj: bh.id })).toBe(true);
    expect(bh.slots.contain!.used()).toBe(0);
    expect(rider.containedBy).toBeNull();
    expect(rider.owner).toBe(2);
  });

  it('a target that dies during the Override leaves no record and no revert; a caster that dies does not end it', () => {
    const { w, wraith } = ready();
    const a = w.make('u2050.Blockhouse', 2, 600, 500);
    expect(press(w, wraith, OVERRIDE, { obj: a.id })).toBe(true);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [wraith.id] } as never);
    w.run(10);
    expect(w.events.some((e) => e.type === 'objectDied' && e.victim === wraith.id)).toBe(true);
    expect(a.owner).toBe(1); // the caster's death does not end it
    expect(overridesOf(w.world)!.size).toBe(1);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [a.id] } as never);
    w.run(620);
    expect(overridesOf(w.world)!.size).toBe(0);
    expect(w.events.filter((e) => e.type === 'ownerChanged' && e.reason === 'revert')).toEqual([]);
  });

  it('an original owner that was defeated meanwhile: the object is destroyed at the end, not given back', () => {
    const { w, wraith } = ready((x) => {
      x.make('u2050.CommandHub', 1, 100, 100);
      x.make('u2050.CommandBunker', 2, 250, 250);
    });
    const bh = w.make('u2050.Blockhouse', 2, 600, 500);
    const bunker = w.world.objects().find((o) => o.template.id === 'u2050.CommandBunker') as SimObject;
    expect(press(w, wraith, OVERRIDE, { obj: bh.id })).toBe(true);
    w.world.enqueue({ type: 'debug.kill', player: 2, objects: [bunker.id] } as never);
    w.run(5);
    expect(w.world.victory.isDefeated(2)).toBe(true);
    expect(bh.owner).toBe(1); // the defeat did not reach it: it was not Kiln's
    w.run(620);
    expect(bh.owner).toBe(1);
    expect(w.events.some((e) => e.type === 'objectDied' && e.victim === bh.id)).toBe(true);
    expect(w.events.filter((e) => e.type === 'ownerChanged' && e.id === bh.id && e.reason === 'revert')).toEqual([]);
  });
});

describe('the Mesh sweeps both owners on the change', () => {
  it('a Relay Pylon given to another side stops lending range to its old owner on the same tick, and starts for a side with a Hub of its own', () => {
    const w = u2050World(5);
    w.make('u2050.CommandHub', 1, 500, 500);
    const pylon = w.make('u2050.RelayPylon', 1, 800, 500);
    const sabre = w.make('u2050.Sabre', 1, 1000, 560); // 208 from the pylon, 500 from the Hub: only the pylon reaches it
    w.make('u2050.CommandHub', 2, 1500, 500);
    const ram = w.make('u2050.Ram', 2, 1000, 440); // 208 from the pylon, 500 from Kiln's Hub: only the pylon could reach it, and it is Argent's
    w.run(10);
    expect(bonus(sabre)).toContain('mesh');
    expect(bonus(ram)).not.toContain('mesh');
    expect(startOverride(w.world, pylon, 2, 600)).toBe(true);
    // no step has run since the change: the flags are right now, for both owners
    expect(bonus(sabre)).not.toContain('mesh');
    expect(bonus(ram)).not.toContain('mesh'); // the pylon (800) is 500 from Kiln's Hub (1500): not joined
    w.run(700);
    expect(pylon.owner).toBe(1);
    expect(bonus(sabre)).toContain('mesh');
  });

  it('a pylon turned inside reach of the new owner\'s Hub lends that owner range at once', () => {
    const w = u2050World(5);
    w.make('u2050.CommandHub', 1, 500, 500);
    const pylon = w.make('u2050.RelayPylon', 1, 800, 500);
    w.make('u2050.CommandHub', 2, 1100, 500);
    const ram = w.make('u2050.Ram', 2, 700, 500); // 100 from the pylon, 400 from Kiln's Hub: only the pylon could reach it
    w.run(10);
    expect(bonus(ram)).not.toContain('mesh');
    expect(startOverride(w.world, pylon, 2, 600)).toBe(true);
    expect(bonus(ram)).toContain('mesh'); // 300 from Kiln's Hub: joined, and now Kiln's
  });
});

describe('no random draw', () => {
  it('a Wraith that is never pressed leaves the logic RNG stream where the same world without the components leaves it', () => {
    const state = (strip: boolean): string => {
      const w = u2050World(9, (files) => {
        if (!strip) return;
        const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
        for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'blink' && c.type !== 'override');
      });
      w.make('u2050.Wraith', 1, 300, 300);
      const bh = w.make('u2050.Blockhouse', 2, 380, 300);
      w.make('u2050.Ram', 2, 420, 300);
      w.world.enqueue({ type: 'attackObject', player: 2, objects: [bh.id], target: bh.id } as never);
      w.run(300);
      return w.world.rng.getState().join(',');
    };
    expect(state(false)).toBe(state(true));
  });
});
