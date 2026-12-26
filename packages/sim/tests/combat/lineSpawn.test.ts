// `power.lineSpawn` (FI-7 F1, docs/components/line-spawn.md) on a synthetic template: an Argent Fusion Plant is given a line-target power that makes `test.Mark` objects along a drawn line.
// Hard-coded expected values. The power and the template are added to the committed 2050 rules in memory; no content uses the component yet.
import { describe, expect, it, vi } from 'vitest';
import type { SimObject, Vec2 } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { partsU2050 } from '../../src/parts/u2050';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { LINE_SPAWN_MAX_OBJECTS, LineSpawn } from '../../src/combat/lineSpawn';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { RulesFiles } from '../fixtures/u2050';

const POWER = 'test.Power_LineSpawn';
const MARK = 'test.Mark';
const A: Vec2 = { x: 1000, y: 1000 };
const B: Vec2 = { x: 1400, y: 1000 };

type Cfg = Partial<{ count: number; spacing: number; stepTicks: number }>;

/** The rules with a `test.Mark` object (a bare structure) and a Fusion Plant that carries `power.lineSpawn`. */
const withPower = (cfg: Cfg) => (files: RulesFiles): void => {
  const objects = files.objects!.entries as { id: string; components: { key: string; type: string; config: unknown; unmapped: unknown[] }[]; kinds: string[] }[];
  const plant = objects.find((o) => o.id === 'u2050.FusionPlant')!;
  const mark = JSON.parse(JSON.stringify(plant)) as typeof plant;
  mark.id = MARK;
  mark.components = mark.components.filter((c) => c.type === 'body.structure');
  objects.push(mark);
  plant.components.push({
    key: 'pw.test.0', type: 'power.lineSpawn', unmapped: [],
    config: { specialPower: POWER, startsPaused: false, scriptedSpecialPowerOnly: false, template: MARK, stepTicks: 0, ...cfg },
  });
  const powers = files.specialPowers!.entries as Record<string, unknown>[];
  powers.push({ ...(powers.find((p) => p.id === 'u2050.Power_Blackout') as Record<string, unknown>), id: POWER, power: 'lineSpawnTest', reloadMs: 0 });
  // the button: a line target up to 1600 long, in the Fusion Plant's command set
  const commands = files.commands!.entries as Record<string, unknown>[];
  commands.push({ id: 'test.Cmd_LineSpawn', action: 'specialPower', object: null, upgrade: null, specialPower: POWER, sciences: [], weaponSlot: null, options: ['needTargetLine:1600'], unmapped: [] });
  const set = (files.commandSets!.entries as { id: string; slots: { slot: number; command: string }[] }[]).find((s) => s.id === 'u2050.Set_FusionPlant')!;
  set.slots.push({ slot: 2, command: 'test.Cmd_LineSpawn' });
};

const scene = (cfg: Cfg, seed = 3) => {
  const w = u2050World(seed, withPower(cfg));
  const plant = w.make('u2050.FusionPlant', 1, 300, 300);
  const marks = (): SimObject[] => w.world.objects().filter((o) => o.template.id === MARK);
  return { w, plant, marks };
};

const order = (w: ReturnType<typeof u2050World>, o: SimObject, pos?: unknown, to?: unknown): void => {
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [o.id], power: POWER, ...(pos === undefined ? {} : { pos }), ...(to === undefined ? {} : { to }) } as never);
};

const spawn = (w: ReturnType<typeof u2050World>): LineSpawn => w.world.objects().flatMap((o) => o.components).find((c) => c.type === 'power.lineSpawn') as LineSpawn;

describe('the line makes the objects', () => {
  it('a line of 400 with spacing 50 makes 9 objects at x = 1000, 1050 ... 1400, facing the line', () => {
    const { w, plant, marks } = scene({ spacing: 50 });
    order(w, plant, A, B);
    w.run(2);
    const made = marks();
    expect(made.map((o) => [o.pos.x, o.pos.y])).toEqual([[1000, 1000], [1050, 1000], [1100, 1000], [1150, 1000], [1200, 1000], [1250, 1000], [1300, 1000], [1350, 1000], [1400, 1000]]);
    expect(made.every((o) => o.owner === 1 && o.yaw === 0)).toBe(true);
  });

  it('a diagonal line turns every object to its direction (atan2(300, 400) = 0.6435011087932844)', () => {
    const { w, plant, marks } = scene({ count: 3 });
    order(w, plant, { x: 1000, y: 1000 }, { x: 1400, y: 1300 });
    w.run(2);
    const made = marks();
    expect(made.map((o) => [o.pos.x, o.pos.y])).toEqual([[1000, 1000], [1200, 1150], [1400, 1300]]);
    expect(made.every((o) => Math.abs(o.yaw - 0.6435011087932844) < 1e-9)).toBe(true);
  });

  it('count 5 over the same line is 100 apart; count 1 is one object at A', () => {
    const five = scene({ count: 5 });
    order(five.w, five.plant, A, B);
    five.w.run(2);
    expect(five.marks().map((o) => o.pos.x)).toEqual([1000, 1100, 1200, 1300, 1400]);
    const one = scene({ count: 1 });
    order(one.w, one.plant, A, B);
    one.w.run(2);
    expect(one.marks().map((o) => o.pos.x)).toEqual([1000]);
  });
});

describe('the line runs', () => {
  it('with stepTicks 10, object 5 appears on tick 50 after the press and not before', () => {
    const { w, plant, marks } = scene({ spacing: 50, stepTicks: 10 });
    order(w, plant, A, B);
    w.run(1); // the press tick: object 0
    const press = w.world.tick;
    expect(marks().length).toBe(1);
    const seen: Record<number, number> = {};
    for (let i = 0; i < 120; i++) {
      w.run(1);
      for (let n = 0; n <= marks().length; n++) if (seen[n] === undefined && marks().length > n) seen[n] = w.world.tick - press;
    }
    // object i is the (i+1)th made; the press tick is the tick object 0 is made on
    expect(marks().length).toBe(9);
    expect(seen[5]).toBe(50 - 0);
    expect(seen[4]).toBe(40);
    expect(seen[8]).toBe(80);
  });

  it('a run is under way after the press and over once the last object is made', () => {
    const { w, plant } = scene({ spacing: 50, stepTicks: 10 });
    w.run(3);
    order(w, plant, A, B);
    w.run(2);
    expect(spawn(w).running()).toBe(true);
    w.run(100);
    expect(spawn(w).running()).toBe(false);
  });
});

describe('the verdict', () => {
  it('refuses a missing end, a zero-length line, NaN, a string, an object target and a line of more than 64 objects; and makes nothing', () => {
    const { w, plant, marks } = scene({ spacing: 5 });
    const bad: [unknown, unknown][] = [[A, undefined], [A, A], [A, { x: Number.NaN, y: 1 }], [A, { x: '1400', y: 1000 }], [A, B]];
    for (const [pos, to] of bad) order(w, plant, pos, to);
    w.run(5);
    expect(marks().length).toBe(0);
    expect(spawn(w).running()).toBe(false);
    const ok = scene({ spacing: 5 });
    order(ok.w, ok.plant, A, { x: 1300, y: 1000 }); // 300 / 5 + 1 = 61 objects: allowed
    ok.w.run(2);
    expect(ok.marks().length).toBe(61);
  });

  it('a caster that is dead makes nothing, and its run stops when it dies', () => {
    const { w, plant, marks } = scene({ spacing: 50, stepTicks: 10 });
    order(w, plant, A, B);
    w.run(25);
    expect(marks().length).toBe(3);
    w.world.destroy(plant.id);
    w.run(100);
    expect(marks().length).toBe(3);
  });

  it('powerTargetVerdict (the control bar and the AI) agrees with the sim', () => {
    const { w, plant } = scene({ spacing: 50 });
    const cmd = powerButton(w.world, plant, POWER, true)!;
    expect(cmd).toBeDefined();
    expect(powerTargetVerdict(w.world, 1, cmd, { pos: A, to: B }, plant)).toBeNull();
    expect(powerTargetVerdict(w.world, 1, cmd, { pos: A, to: A }, plant)).toBe('invalidTarget');
    expect(powerTargetVerdict(w.world, 1, cmd, { pos: A }, plant)).toBe('invalidTarget');
    // the button's own length limit (1600) and, within it, the module's cap of 64 objects
    expect(powerTargetVerdict(w.world, 1, cmd, { pos: A, to: { x: 1000 + 1600, y: 1000 } }, plant)).toBeNull(); // 33 objects
    expect(powerTargetVerdict(w.world, 1, cmd, { pos: A, to: { x: 1000 + 1601, y: 1000 } }, plant)).toBe('invalidTarget');
  });

  it('refuses an end off the map (outside map.extent), on either side, and accepts both ends inside it', () => {
    // 301 cells of 10 units: the extent ends at 3010, and the vision grid (cells of 40) reaches to 3040. A point in that strip is a clear cell on the open map,
    // so only the extent check refuses it.
    const w = u2050World(3, withPower({ spacing: 50 }), 301);
    const plant = w.make('u2050.FusionPlant', 1, 300, 300);
    const { lo, hi } = w.world.map.extent;
    const cell = w.world.vision.cell(1, Math.floor((hi.x + 10) / w.world.vision.cellSize), Math.floor(1000 / w.world.vision.cellSize));
    expect(cell, 'the strip past the extent is in the grid and clear: the extent check is the only guard').toBe('clear');
    const verdictOf = (pos: Vec2, to: Vec2) => powerTargetVerdict(w.world, 1, powerButton(w.world, plant, POWER, true)!, { pos, to }, plant);
    // short lines (the button's own 1600 cap does not decide them)
    expect(verdictOf({ x: lo.x - 10, y: 1000 }, { x: lo.x + 300, y: 1000 })).toBe('invalidTarget');
    expect(verdictOf({ x: hi.x - 100, y: 1000 }, { x: hi.x + 20, y: 1000 })).toBe('invalidTarget');
    expect(verdictOf({ x: 1000, y: hi.y + 10 }, { x: 1000, y: hi.y - 390 })).toBe('invalidTarget');
    expect(verdictOf({ x: lo.x, y: lo.y }, { x: lo.x + 400, y: lo.y })).toBeNull(); // on the edge is on the map
    expect(verdictOf({ x: hi.x - 100, y: 1000 }, { x: hi.x, y: 1000 })).toBeNull();
  });

  it('refuses a line either of whose ends is on a cell the owner does not see clear (the rule blink uses), and says so to the sim too', () => {
    const { w, plant, marks } = scene({ spacing: 50 });
    const verdictOf = (pos: Vec2, to: Vec2) => powerTargetVerdict(w.world, 1, powerButton(w.world, plant, POWER, true)!, { pos, to }, plant);
    const real = w.world.vision.cell.bind(w.world.vision);
    const size = w.world.vision.cellSize;
    const fogAt = (p: Vec2) => {
      const cx = Math.floor(p.x / size);
      const cy = Math.floor(p.y / size);
      vi.spyOn(w.world.vision, 'cell').mockImplementation((player, x, y) => (x === cx && y === cy ? 'fogged' : real(player, x, y)));
    };
    fogAt(B); // the far end is fogged
    expect(verdictOf(A, B)).toBe('invalidTarget');
    vi.restoreAllMocks();
    fogAt(A); // the near end is fogged
    expect(verdictOf(A, B)).toBe('invalidTarget');
    vi.restoreAllMocks();
    expect(verdictOf(A, B)).toBeNull();
    // the sim refuses the same press: nothing is made and nothing is spent
    fogAt(B);
    order(w, plant, A, B);
    w.run(5);
    vi.restoreAllMocks();
    expect(marks().length).toBe(0);
    expect(spawn(w).running()).toBe(false);
  });
});

describe('the runs are bounded', () => {
  it('a run whose count is set past the cap makes no more than LINE_SPAWN_MAX_OBJECTS objects in one advance, and ends', () => {
    // the advance is asked for a tick far past every due object at once: without the clamp in advance, all 1000 would be made in that one call
    const { w, plant, marks } = scene({ spacing: 50, stepTicks: 10 });
    order(w, plant, A, B);
    w.run(1); // object 0 is made on the press; the run is under way
    const inner = spawn(w) as unknown as { runs: { count: number }[]; advance(tick: number): unknown };
    inner.runs[0]!.count = 1000;
    inner.advance(w.world.tick + 100_000);
    expect(marks().length).toBe(LINE_SPAWN_MAX_OBJECTS);
    expect(spawn(w).running()).toBe(false);
  });
});

describe('save and load', () => {
  const restored = (saved: unknown, cfg: Cfg) => {
    const b = u2050World(3, withPower(cfg));
    b.make('u2050.FusionPlant', 1, 300, 300);
    b.world.restore(saved as never);
    return b;
  };

  it('a checkpoint taken mid-run restores to the same hash and finishes the line with the same objects', () => {
    const cfg = { spacing: 50, stepTicks: 10 };
    const { w, plant, marks } = scene(cfg);
    order(w, plant, A, B);
    w.run(25);
    expect(marks().length).toBe(3);
    const saved = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    const b = restored(saved, cfg);
    expect(b.world.hash()).toBe(w.world.hash());
    w.run(100);
    b.run(100);
    const list = (x: ReturnType<typeof u2050World>) => x.world.objects().filter((o) => o.template.id === MARK).map((o) => [o.pos.x, o.pos.y, o.yaw]);
    expect(list(b).length).toBe(9);
    expect(list(b)).toEqual(list(w));
    expect(b.world.hash()).toBe(w.world.hash());
  });

  it('a save without the run state is refused at restore (the line and the next index hang on it)', () => {
    const cfg = { spacing: 50, stepTicks: 10 };
    const { w, plant } = scene(cfg);
    order(w, plant, A, B);
    w.run(25);
    const cp = JSON.parse(JSON.stringify(w.world.checkpoint({ omit: { match: (v: object) => v instanceof LineSpawn, field: 'runs' } }))) as ReturnType<typeof w.world.checkpoint>;
    expect(() => restored(cp, cfg)).toThrow(); // the omitted list is undefined on load: the restore does not produce a world
  });

  it.each<[string, (r: Record<string, number>) => void]>([
    ['a count past the cap', (r) => { r.count = LINE_SPAWN_MAX_OBJECTS + 1; }],
    ['a count of zero', (r) => { r.count = 0; }],
    ['a count that is not a whole number', (r) => { r.count = 2.5; }],
    ['a next index past the count', (r) => { r.next = (r.count as number) + 1; }],
    ['a negative next index', (r) => { r.next = -1; }],
    ['a line that is not finite', (r) => { r.ux = Number.POSITIVE_INFINITY; }],
  ])('a checkpoint with %s is refused at restore, not run', (_what, corrupt) => {
    const cfg = { spacing: 50, stepTicks: 10 };
    const { w, plant } = scene(cfg);
    order(w, plant, A, B);
    w.run(25);
    corrupt((spawn(w) as unknown as { runs: Record<string, number>[] }).runs[0]!);
    const cp = JSON.parse(JSON.stringify(w.world.checkpoint())) as ReturnType<typeof w.world.checkpoint>;
    expect(() => restored(cp, cfg)).toThrow(/line-spawn run does not fit/);
  });

  it('the factory exists only for content that configures the component', () => {
    const files = loadU2050Files();
    const factories = (): string[] => partsU2050(compileContent(rulesetFromFiles(files))).factories.map((f) => f.type);
    // FI-7 A2: the committed rules configure it (Hardline's line on the Command Hub), so the factory is there
    expect(factories()).toContain('power.lineSpawn');
    for (const o of files.objects!.entries as { components: { type: string }[] }[]) o.components = o.components.filter((c) => c.type !== 'power.lineSpawn');
    expect(factories()).not.toContain('power.lineSpawn');
    withPower({ spacing: 50 })(files);
    expect(factories()).toContain('power.lineSpawn');
  });
});
