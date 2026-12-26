// `power.recallUnits` (FI-7 A3, docs/components/recall-units.md) on the committed 2050 rules: Argent's Recall, pressed from the shortcut bar with the player's selection (`objs`).
// Hard-coded expected values. The named checks `seventh id refused` and `enemy id refused` are the ones the slice's mutation proof breaks.
import { describe, expect, it } from 'vitest';
import type { CommandDef, SimEvent, SimObject } from '../../src';
import { powerTargetVerdict } from '../../src/commands/availability';
import { u2050World } from '../fixtures/u2050';

const POWER = 'u2050.Power_Recall';
const SCIENCE = 'u2050.Science_Recall';
const HUB = { x: 400, y: 300 };
const RELOAD_TICKS = 2701;

type W = ReturnType<typeof u2050World>;

const scene = (opts: { science?: boolean } = {}) => {
  const w = u2050World(5);
  if (opts.science !== false) w.world.players[1]!.sciences.add(SCIENCE);
  const hub = w.make('u2050.CommandHub', 1, HUB.x, HUB.y);
  w.run(RELOAD_TICKS); // a power starts on its reload (90 s) when its host is made
  const sabres = (n: number, x = 1500, y = 1200): SimObject[] => Array.from({ length: n }, (_, i) => w.make('u2050.Sabre', 1, x + 40 * i, y));
  return { w, hub, sabres };
};

const press = (w: W, objs: unknown): SimEvent[] => {
  w.world.enqueue({ type: 'specialPowerShortcut', player: 1, power: POWER, objs } as never);
  return w.run(2);
};
const reasons = (events: SimEvent[]): string[] => events.filter((e) => e.type === 'commandRejected').map((e) => (e as unknown as { reason: string }).reason);
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
const at = (os: SimObject[]): number[][] => os.map((o) => [o.pos.x, o.pos.y]);

describe('Recall puts the selected units around the Command Hub', () => {
  it('six Sabres 1300 away stand within 120 of the Hub the tick after the press, on distinct spots, and the reload starts', () => {
    const { w, sabres } = scene();
    const six = sabres(6);
    expect(six.every((s) => dist(s.pos, HUB) > 1300)).toBe(true);
    const events = press(w, six.map((s) => s.id));
    expect(reasons(events)).toEqual([]);
    expect(six.map((s) => dist(s.pos, HUB) <= 120)).toEqual([true, true, true, true, true, true]);
    expect(new Set(at(six).map((p) => p.join(','))).size).toBe(6);
    expect(events.filter((e) => e.type === 'teleported')).toHaveLength(6);
    // the 90 s reload: a second press at once is refused
    expect(reasons(press(w, six.map((s) => s.id)))).toEqual(['notReady']);
  });

  it('each unit goes to the hub nearest it, and a hub still under construction is not a destination', () => {
    const { w, sabres } = scene();
    const far = w.make('u2050.CommandHub', 1, 2600, 300);
    // an unfinished hub nearer to the unit than `far`
    const unfinished = w.world.create('u2050.CommandHub', 1, { x: 2350, y: 320, z: 0 }, 0, { underConstruction: true });
    expect(unfinished.constructionPercent).not.toBe(-1);
    const [east] = sabres(1, 2400, 300);
    const [west] = sabres(1, 700, 300);
    expect(reasons(press(w, [east!.id, west!.id]))).toEqual([]);
    expect(dist(east!.pos, far.pos) <= 120).toBe(true);
    expect(dist(west!.pos, HUB) <= 120).toBe(true);
  });
});

describe('Recall refuses what is not the caster\'s to move', () => {
  it('a seventh id is refused (seventh id refused), and nobody moves', () => {
    const { w, sabres } = scene();
    const seven = sabres(7);
    const before = at(seven);
    expect(reasons(press(w, seven.map((s) => s.id)))).toEqual(['invalidTarget']);
    expect(at(seven)).toEqual(before);
  });

  it('an enemy id in the list is refused (enemy id refused), and the own units in the same list do not move either', () => {
    const { w, sabres } = scene();
    const own = sabres(2);
    const enemy = w.make('u2050.Ram', 2, 1700, 1200);
    const all = [...own, enemy];
    const before = at(all);
    const events = press(w, [own[0]!.id, enemy.id, own[1]!.id]);
    expect(reasons(events)).toEqual(['invalidTarget']);
    expect(at(all)).toEqual(before);
    expect(events.filter((e) => e.type === 'teleported')).toEqual([]);
  });

  it('an ally id is refused too: only the caster\'s own units are moved', () => {
    const { w, sabres } = scene();
    const [mine] = sabres(1);
    const ally = w.make('u2050.Sabre', 3, 1700, 1200);
    w.world.setRelationship?.(1, 3, 'allies');
    const before = at([mine!, ally]);
    expect(reasons(press(w, [mine!.id, ally.id]))).toEqual(['invalidTarget']);
    expect(at([mine!, ally])).toEqual(before);
  });

  it.each([
    ['an empty list', []],
    ['a repeated id', 'dup'],
    ['a string id', ['7']],
    ['NaN', [Number.NaN]],
    ['Infinity', [Number.POSITIVE_INFINITY]],
    ['a fraction', [1.5]],
    ['a negative id', [-3]],
    ['an id that names nothing', [987654]],
    ['null', null],
    ['an object, not a list', { 0: 1, length: 1 }],
    ['a null entry', [null]],
  ])('%s is refused with invalidTarget and nothing moves', (_name, bad) => {
    const { w, sabres } = scene();
    const [s] = sabres(1);
    const objs = bad === 'dup' ? [s!.id, s!.id] : bad;
    const before = at([s!]);
    expect(reasons(press(w, objs))).toEqual(['invalidTarget']);
    expect(at([s!])).toEqual(before);
  });

  it('a structure, an aircraft and a dead unit in the list are refused', () => {
    const { w, hub, sabres } = scene();
    const [s] = sabres(1);
    const shrike = w.make('u2050.Shrike', 1, 1500, 1500);
    const dead = w.make('u2050.Sabre', 1, 1600, 1500);
    (dead.slots.body as unknown as { kill(by: null): void }).kill(null);
    w.run(1);
    for (const bad of [hub, shrike, dead]) expect(reasons(press(w, [s!.id, bad.id])), `refused ${bad.template.id}`).toEqual(['invalidTarget']);
  });

  it('an infantry unit riding inside a Mender is refused', () => {
    const { w } = scene();
    const mender = w.make('u2050.Mender', 1, 1500, 1500);
    const lancer = w.make('u2050.Lancer', 1, 1500, 1510);
    expect(mender.slots.contain!.add(lancer)).toBe(true);
    expect(lancer.containedBy).toBe(mender.id);
    expect(reasons(press(w, [lancer.id]))).toEqual(['invalidTarget']);
  });

  it('without the science the press is refused and nobody moves', () => {
    const { w, sabres } = scene({ science: false });
    const [s] = sabres(1);
    const before = at([s!]);
    expect(reasons(press(w, [s!.id]))).toHaveLength(1);
    expect(at([s!])).toEqual(before);
  });
});

describe('only a selection button takes a list', () => {
  it('a button with no target options, or a position button, refuses a command that carries objs', () => {
    const { w } = scene();
    const button = (options: string[]): CommandDef => ({ id: 't', action: 'specialPower', object: null, upgrade: null, specialPower: POWER, sciences: [], weaponSlot: null, options });
    expect(powerTargetVerdict(w.world, 1, button([]), { objs: [1] })).toBe('invalidTarget');
    expect(powerTargetVerdict(w.world, 1, button(['needTargetPos']), { pos: { x: 1, y: 1 }, objs: [1] })).toBe('invalidTarget');
    expect(powerTargetVerdict(w.world, 1, button(['needTargetPos']), { pos: { x: 1, y: 1 } })).toBe(null);
    expect(powerTargetVerdict(w.world, 1, button(['needSelection:6']), { pos: { x: 1, y: 1 } })).toBe('invalidTarget');
    expect(powerTargetVerdict(w.world, 1, button(['needSelection:6']), { objs: [1, 2, 3, 4, 5, 6] })).toBe(null);
    expect(powerTargetVerdict(w.world, 1, button(['needSelection:6']), { objs: [1, 2, 3, 4, 5, 6, 7] })).toBe('invalidTarget');
  });
});
