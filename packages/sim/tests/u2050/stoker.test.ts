// 2050 Kiln generals, slice K9 (docs/plans/2050-generals-kiln-build.md): the Stoker, the Host's card unit, on the committed 2050 rules. Heavy infantry with a flame lance (range 90) and a back
// tank (`heatDraw`: each second up to 6 heat off every own heat object within 120, into its own heat). Every expected number is written out here. It belongs to no general yet (K12), so the tests place it directly.
import { describe, expect, it } from 'vitest';
import { heatOf } from '../../src/combat/heat';
import type { SimObject } from '../../src';
import { loadU2050Files, u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const WEAPON = 'u2050.Weapon_FlameLance';

type Obj = { id: string; buildable?: string; kinds: string[]; components: { type: string; config: Record<string, unknown> }[] };
const rules = (): Obj[] => loadU2050Files()['objects']!.entries as Obj[];
const hp = (o: SimObject): number => o.slots.body?.health ?? 0;

describe('the Stoker in the rules', () => {
  it('is a Kiln infantryman (the Host card unit, K12): one heat config, one heatDraw of 6 a second within 120, and a flame lance of range 90', () => {
    const s = rules().find((o) => o.id === 'u2050.Stoker')!;
    expect(s.buildable).toBe('yes');
    expect(s.kinds).toContain('infantry');
    expect(s.components.filter((x) => x.type === 'heat')).toHaveLength(1);
    const draw = s.components.filter((x) => x.type === 'heatDraw');
    expect(draw).toHaveLength(1);
    expect([draw[0]!.config['perSecond'], draw[0]!.config['radius']]).toEqual([6, 120]);
    const gun = (loadU2050Files()['weapons']!.entries as { id: string; range: number; damage: { type: string; primary: number } }[]).find((w) => w.id === WEAPON)!;
    expect([gun.range, gun.damage.type, gun.damage.primary]).toEqual([90, 'flame', 8]);
  });

  it('a Kiln player cannot train it at a Drill Yard (before K12 no general adds it), while a Levy trained beside it is built', () => {
    const g = u2050World(1);
    const yard = g.make('u2050.DrillYard', KILN, 400, 400);
    g.make('u2050.FusionFurnace', KILN, 300, 300);
    g.world.enqueue({ type: 'train', player: KILN, objects: [yard.id], template: 'u2050.Stoker' });
    g.world.enqueue({ type: 'train', player: KILN, objects: [yard.id], template: 'u2050.Levy' });
    g.run(900);
    expect(g.events.filter((e) => e.type === 'commandRejected')).toHaveLength(1);
    const made = g.world.objects().map((o) => o.template.id);
    expect(made.filter((t) => t === 'u2050.Stoker')).toHaveLength(0);
    expect(made.filter((t) => t === 'u2050.Levy').length).toBeGreaterThanOrEqual(1);
  });
});

describe('the Stoker in play', () => {
  it('flames infantry at 88 without moving: every shot is the lance, the target loses health and the Stoker heats', () => {
    const g = u2050World(1);
    const s = g.make('u2050.Stoker', KILN, 500, 500);
    const foe = g.make('u2050.Levy', ARGENT, 588, 500);
    g.world.enqueue({ type: 'attackObject', player: KILN, objects: [s.id], target: foe.id });
    let shots = 0;
    for (let i = 0; i < 90; i++) for (const e of g.run(1)) if (e.type === 'weaponFired' && e.source === s.id && e.weapon === WEAPON) shots++;
    expect(shots).toBeGreaterThanOrEqual(5);
    expect(hp(foe)).toBeLessThan(foe.slots.body!.maxHealth);
    expect(s.pos.x).toBeCloseTo(500, 0); // in range already, so it never had to walk
    expect(heatOf(s)!.heat).toBeGreaterThan(0);
  });

  it('a target at 160 is out of reach: it walks closer before it flames', () => {
    const g = u2050World(1);
    const s = g.make('u2050.Stoker', KILN, 500, 500);
    const foe = g.make('u2050.Levy', ARGENT, 660, 500);
    g.world.enqueue({ type: 'attackObject', player: KILN, objects: [s.id], target: foe.id });
    expect(g.until(() => g.events.some((e) => e.type === 'weaponFired' && e.source === s.id), 300)).toBe(true);
    expect(s.pos.x).toBeGreaterThan(505);
  });

  it('standing beside hot Levies and a Ram it cools them by 6 a second each while its own heat rises by what it took; an enemy Levy and one out of reach are left alone', () => {
    const g = u2050World(1);
    const s = g.make('u2050.Stoker', KILN, 500, 500);
    const levy = g.make('u2050.Levy', KILN, 520, 500);
    const ram = g.make('u2050.Ram', KILN, 500, 540);
    const far = g.make('u2050.Levy', KILN, 800, 800);
    const enemy = g.make('u2050.Levy', ARGENT, 510, 500);
    for (const o of [levy, ram, far, enemy]) heatOf(o)!.setHeat(60);
    const before = heatOf(s)!.heat;
    g.run(2);
    expect([heatOf(levy)!.heat, heatOf(ram)!.heat]).toEqual([54, 54]);
    expect([heatOf(far)!.heat, heatOf(enemy)!.heat]).toEqual([60, 60]);
    expect(heatOf(s)!.heat).toBe(before + 12);
  });
});
