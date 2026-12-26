// `recall` and `projector` (FI-6a-8, docs/components/recall-projector.md) on the real 2050 content. The scenarios `mender-recall` and `vigil-projector` pin the behaviour end to end (a checkpoint
// inside the wall's life too); these tests pin what a scenario cannot reach: the gate, the verdict tables, the placement rules (nearest building, spread, no room), the reload that a refused
// press does not start, the wall's exact life and what it leaves behind, and the RNG stream.
import { describe, expect, it } from 'vitest';
import type { CommandDef, ContainSlot, SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { partsU2050 } from '../../src/parts/u2050';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const RECALL = 'u2050.Ability_MenderRecall';
const PROJECTOR = 'u2050.Ability_VigilProjector';
/** Recall's reload is 45 s (1350 ticks), the Projector's 30 s (900). Both start in reload. */
const RECALL_READY = 1351;
const PROJECTOR_READY = 901;
const WALL = 'u2050.VigilWall';
const rejects = (w: U2050World): { reason?: string }[] => w.events.filter((e) => e.type === 'commandRejected') as { reason?: string }[];

function press(w: U2050World, o: SimObject, power: string): boolean {
  const before = rejects(w).length;
  w.world.enqueue({ type: 'specialPower', player: o.owner, objects: [o.id], power } as never);
  w.run(2);
  return rejects(w).length === before;
}
const button = (w: U2050World, o: SimObject, power: string): CommandDef => powerButton(w.world, o, power) as CommandDef;
const verdict = (w: U2050World, o: SimObject, power: string): string | null => powerTargetVerdict(w.world, o.owner, button(w, o, power), {}, o);
const walls = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === WALL && o.status !== undefined && !(o.status as unknown as { has?: unknown }).has);

/** A Mender for player 1 at (700, 500) carrying `n` Wardens, a Muster Point at (200, 500), and the world run to the tick the Recall is ready. */
function menders(n: number, extra?: (w: U2050World) => void): { w: U2050World; mender: SimObject; riders: SimObject[]; muster: SimObject } {
  const w = u2050World(5);
  const muster = w.make('u2050.MusterPoint', 1, 200, 500);
  const mender = w.make('u2050.Mender', 1, 700, 500);
  const riders = Array.from({ length: n }, (_v, i) => w.make('u2050.Warden', 1, 690, 480 + i * 12));
  for (const r of riders) expect((mender.slots.contain as ContainSlot).add(r)).toBe(true);
  extra?.(w);
  w.run(RECALL_READY);
  return { w, mender, riders, muster };
}

describe('the gate', () => {
  it('the 2050 content registers both factories; a ruleset without the components registers neither', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toEqual(expect.arrayContaining(['recall', 'projector']));
    const files = loadU2050Files();
    const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
    for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'recall' && c.type !== 'projector');
    const without = types(compileContent(rulesetFromFiles(files)));
    expect(without).not.toContain('recall');
    expect(without).not.toContain('projector');
  });
});

describe('recall', () => {
  it('puts every carried infantry out at the exit of the Muster Point: released, placed apart, health kept, orders cancelled, one `teleported` each', () => {
    const { w, mender, riders, muster } = menders(3);
    for (const r of riders) expect(r.containedBy).toBe(mender.id);
    riders[0]!.slots.body!.health = 40;
    expect(verdict(w, mender, RECALL)).toBeNull();
    expect(press(w, mender, RECALL)).toBe(true);
    expect((mender.slots.contain as ContainSlot).used()).toBe(0);
    const spots = riders.map((r) => ({ x: r.pos.x, y: r.pos.y }));
    for (const r of riders) {
      expect(r.containedBy).toBeNull();
      expect(Math.hypot(r.pos.x - muster.pos.x, r.pos.y - muster.pos.y), `${r.id} is at the Muster Point`).toBeLessThan(110);
      expect(r.slots.ai!.goal().kind).toBe('idle');
    }
    expect(riders[0]!.slots.body!.health).toBe(40);
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) expect(Math.hypot(spots[i]!.x - spots[j]!.x, spots[i]!.y - spots[j]!.y), `${i} and ${j} stand apart`).toBeGreaterThan(5);
    expect(w.events.filter((e) => e.type === 'teleported')).toHaveLength(3);
    // the partition finds them there and not at the Mender
    const at = (x: number, y: number): number[] => w.world.services.partition.inRange({ x, y, z: 0 }, 150, 'center2d').map((o) => o.id);
    for (const r of riders) { expect(at(200, 500)).toContain(r.id); expect(at(700, 500)).not.toContain(r.id); }
  });

  it('goes to the nearest own finished Muster Point (the lower id on a tie), never an enemy\'s, an unfinished one, or another kind of building', () => {
    const { w, mender, riders } = menders(1, (x) => {
      x.make('u2050.MusterPoint', 2, 640, 500); // an enemy's, nearest of all
      x.world.create('u2050.MusterPoint', 1, { x: 660, y: 560, z: 0 }, 0, { underConstruction: true }); // not finished
      x.make('u2050.Foundry', 1, 640, 440); // not a Muster Point
      x.make('u2050.MusterPoint', 1, 450, 500); // the nearest own one: 250 away
    });
    expect(press(w, mender, RECALL)).toBe(true);
    expect(Math.hypot(riders[0]!.pos.x - 450, riders[0]!.pos.y - 500)).toBeLessThan(110);

    const tie = menders(1, (x) => {
      x.make('u2050.MusterPoint', 1, 700, 200); // 300 north of the Mender; the first (200, 500) is 500 west: the nearer one wins
      x.make('u2050.MusterPoint', 1, 700, 800); // 300 south, the higher id: loses the tie
    });
    expect(press(tie.w, tie.mender, RECALL)).toBe(true);
    expect(tie.riders[0]!.pos.y, 'the north one, the lower id of the two at the same distance').toBeLessThan(300);
  });

  it('is refused (and the refusal starts no reload) when nobody is carried, there is no Muster Point, or the Muster Point is not finished or not its owner\'s', () => {
    const empty = menders(0);
    expect(verdict(empty.w, empty.mender, RECALL)).toBe('invalidTarget');
    expect(press(empty.w, empty.mender, RECALL)).toBe(false);

    const none = menders(2, (x) => { for (const o of x.world.objects()) if (o.template.id === 'u2050.MusterPoint') o.slots.body!.kill(null); });
    none.w.run(5);
    expect(verdict(none.w, none.mender, RECALL)).toBe('invalidTarget');
    expect(press(none.w, none.mender, RECALL)).toBe(false);
    expect((none.mender.slots.contain as ContainSlot).used()).toBe(2); // nobody left the Mender

    // a refused press cost nothing: once a Muster Point stands, the same ready Recall works at once
    const late = none.w.make('u2050.MusterPoint', 1, 300, 500);
    expect(press(none.w, none.mender, RECALL)).toBe(true);
    expect(none.riders.every((r) => r.containedBy === null && Math.hypot(r.pos.x - late.pos.x, r.pos.y - late.pos.y) < 110)).toBe(true);

    const foes = menders(1, (x) => { for (const o of x.world.objects()) if (o.template.id === 'u2050.MusterPoint') o.owner = 2; });
    expect(verdict(foes.w, foes.mender, RECALL)).toBe('invalidTarget');
  });

  it('the reload is 45 s from an accepted press: a second load is refused until 1350 ticks have passed', () => {
    const { w, mender, riders } = menders(1);
    const start = w.world.tick;
    expect(press(w, mender, RECALL)).toBe(true);
    (mender.slots.contain as ContainSlot).add(riders[0]!);
    w.run(1340 - (w.world.tick - start));
    expect(press(w, mender, RECALL)).toBe(false);
    w.run(20);
    expect(press(w, mender, RECALL)).toBe(true);
  });

  it('with no free point to stand on round the Muster Point nobody is moved and the press is refused', () => {
    const { w, mender } = menders(1, (x) => {
      // a grid of Blockhouses over the ground round the Muster Point leaves no standing point within the 60 of spread of its exit
      for (let gx = 100; gx <= 320; gx += 30) for (let gy = 400; gy <= 600; gy += 30) x.make('u2050.Blockhouse', 1, gx, gy);
    });
    expect(verdict(w, mender, RECALL)).toBe('invalidTarget');
    expect(press(w, mender, RECALL)).toBe(false);
    expect((mender.slots.contain as ContainSlot).used()).toBe(1);
  });
});

/** A Vigil for player 1 at (500, 500) facing `yaw`, the world run to the tick the Projector is ready. */
function vigil(yaw = 0, extra?: (w: U2050World) => void): { w: U2050World; v: SimObject } {
  const w = u2050World(5);
  const v = w.world.create('u2050.Vigil', 1, { x: 500, y: 500, z: 0 }, yaw);
  w.world.buildComplete(v);
  extra?.(w);
  w.run(PROJECTOR_READY);
  return { w, v };
}
const wallsOf = (w: U2050World): SimObject[] => w.world.objects().filter((o) => o.template.id === WALL && o.status !== undefined);

describe('projector', () => {
  it('raises a wall of its owner 30 ahead, its long side across the heading (the Vigil facing north puts it 30 north, running east-west), with 600 health', () => {
    const north = vigil(Math.PI / 2);
    expect(wallsOf(north.w)).toHaveLength(0);
    expect(verdict(north.w, north.v, PROJECTOR)).toBeNull();
    expect(press(north.w, north.v, PROJECTOR)).toBe(true);
    const wall = wallsOf(north.w);
    expect(wall).toHaveLength(1);
    expect(wall[0]!.owner).toBe(1);
    expect(wall[0]!.pos.x).toBeCloseTo(500, 6);
    expect(wall[0]!.pos.y).toBeCloseTo(530, 6);
    expect(wall[0]!.yaw).toBeCloseTo(Math.PI, 6); // heading plus a quarter turn: the 60-wide side runs along x
    expect(wall[0]!.slots.body!.maxHealth).toBe(600);
    expect(wall[0]!.geometry).toMatchObject({ shape: 'box', majorRadius: 30, minorRadius: 4 });

    const east = vigil(0);
    expect(press(east.w, east.v, PROJECTOR)).toBe(true);
    expect([wallsOf(east.w)[0]!.pos.x, wallsOf(east.w)[0]!.pos.y]).toEqual([530, 500]);
  });

  it('the wall lasts exactly 15 s (450 ticks), whatever happens to the Vigil, and the reload (30 s) starts at the press', () => {
    const { w, v } = vigil();
    const start = w.world.tick;
    expect(press(w, v, PROJECTOR)).toBe(true);
    const made = wallsOf(w)[0]!;
    // the press was accepted at the tick after `start`; the wall was made then
    const born = w.world.tick - 1;
    expect(born).toBeGreaterThanOrEqual(start);
    v.slots.body!.kill(null); // the caster dies: the wall outlives it
    w.run(440 - (w.world.tick - born));
    expect(wallsOf(w).filter((o) => o.id === made.id && !(o.status as unknown as { has?: unknown }).has)).toHaveLength(1);
    expect(w.world.get(made.id)).toBeDefined();
    w.run(20);
    expect(w.world.get(made.id) === undefined || w.world.get(made.id)!.slots.body!.health <= 0, 'gone after 450 ticks').toBe(true);

    const second = vigil();
    expect(press(second.w, second.v, PROJECTOR)).toBe(true);
    second.w.run(870);
    expect(press(second.w, second.v, PROJECTOR), 'still reloading 870 ticks after the press').toBe(false);
    second.w.run(40);
    expect(press(second.w, second.v, PROJECTOR), 'ready again after 900').toBe(true);
  });

  it('is refused `illegalLocation` (starting no reload) when something stands in the wall\'s footprint, and works once it is clear', () => {
    let ram!: SimObject;
    const { w, v } = vigil(0, (x) => { ram = x.make('u2050.Ram', 2, 530, 520); });
    expect(verdict(w, v, PROJECTOR)).toBe('illegalLocation');
    expect(press(w, v, PROJECTOR)).toBe(false);
    expect(wallsOf(w)).toHaveLength(0);
    // the Ram's death leaves a wreck, which blocks the footprint just as the Ram did: both go
    w.world.destroy(ram.id);
    w.run(2);
    for (const o of w.world.objects()) if (o.template.id === 'u2050.Wreck') w.world.destroy(o.id);
    w.run(2);
    expect(verdict(w, v, PROJECTOR)).toBeNull();
    expect(press(w, v, PROJECTOR)).toBe(true); // the refusal started no reload
    expect(wallsOf(w)).toHaveLength(1);

  });

  it('a Vigil that rides inside something is refused', () => {
    const { w, v } = vigil();
    v.containedBy = 999999;
    expect(verdict(w, v, PROJECTOR)).toBe('invalidTarget');
  });
});

describe('no random draw', () => {
  it('a Recall and a Projector that are pressed leave the logic RNG stream where the same world that never presses them leaves it', () => {
    const state = (pressed: 'none' | 'recall' | 'projector' | 'both'): string => {
      const w = u2050World(9);
      w.make('u2050.MusterPoint', 1, 200, 500);
      const mender = w.make('u2050.Mender', 1, 700, 500);
      const rider = w.make('u2050.Warden', 1, 690, 480);
      (mender.slots.contain as ContainSlot).add(rider);
      const v = w.world.create('u2050.Vigil', 1, { x: 500, y: 700, z: 0 }, 0);
      w.world.buildComplete(v);
      w.run(1400);
      if (pressed === 'recall' || pressed === 'both') expect(press(w, mender, RECALL)).toBe(true);
      if (pressed === 'projector' || pressed === 'both') expect(press(w, v, PROJECTOR)).toBe(true);
      return w.world.rng.getState().join(',');
    };
    expect(state('recall')).toBe(state('none'));
    expect(state('projector')).toBe(state('none'));
  });
});
