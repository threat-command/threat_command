// The Kiln Vesper's three powers (FI-6b-4) on the real 2050 content: Grapple (`jetPack` with `maxRange`, docs/components/jet-pack.md), Yank (a `pull` tether, docs/components/tether.md) and
// Flashover (`flashover`, docs/components/flashover.md). The scenarios `vesper-grapple`, `vesper-yank` and `vesper-flashover` pin each end to end; these tests pin what a scenario cannot reach:
// the gate, the verdicts (what the control bar and the AI are told), the mark's end and its reach into the heat component.
import { describe, expect, it } from 'vitest';
import type { CommandDef, PowerSlot, SimObject } from '../../src';
import { compileContent, rulesetFromFiles } from '../../src';
import { heatOf } from '../../src/combat/heat';
import { flashoversOf, flashoverOf } from '../../src/combat/flashover';
import { jetPackOf } from '../../src/jetPack';
import { tetherOf } from '../../src/combat/tether';
import { partsU2050 } from '../../src/parts/u2050';
import { powerButton, powerTargetVerdict } from '../../src/commands/availability';
import { loadU2050Files, u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const GRAPPLE = 'u2050.Ability_VesperGrapple';
const YANK = 'u2050.Ability_VesperYank';
const FLASHOVER = 'u2050.Ability_VesperFlashover';
const ARGENT = 1;
const KILN = 2;
const button = (w: U2050World, o: SimObject, power: string): CommandDef => powerButton(w.world, o, power) as CommandDef;
const verdict = (w: U2050World, o: SimObject, power: string, target: { obj?: number; pos?: { x: number; y: number } }): string | null => powerTargetVerdict(w.world, o.owner, button(w, o, power), target, o);
const rejects = (w: U2050World): number => w.events.filter((e) => e.type === 'commandRejected').length;

describe('the gate', () => {
  it('the 2050 content registers flashover; a ruleset without the component registers no factory for it; the Vesper carries all three powers and the Levy none', () => {
    const types = (c: ReturnType<typeof compileContent>): string[] => partsU2050(c).factories.map((f) => f.type);
    expect(types(compileContent(rulesetFromFiles(loadU2050Files())))).toContain('flashover');
    const files = loadU2050Files();
    const objects = files['objects'] as unknown as { entries: { components: { type: string }[] }[] };
    for (const o of objects.entries) o.components = o.components.filter((c) => c.type !== 'flashover');
    expect(types(compileContent(rulesetFromFiles(files)))).not.toContain('flashover');
    const w = u2050World(3);
    const v = w.make('u2050.Vesper', KILN, 300, 300);
    expect(flashoverOf(v)).toBeDefined();
    expect(jetPackOf(v)).toBeDefined();
    expect(tetherOf(v)?.cfg.mode).toBe('pull');
    const levy = w.make('u2050.Levy', KILN, 320, 300);
    expect(flashoverOf(levy)).toBeUndefined();
    expect(jetPackOf(levy)).toBeUndefined();
    expect(tetherOf(levy)).toBeUndefined();
  });
});

describe('Grapple: the range limit is in the verdict', () => {
  it('a point 499 away is allowed and one 501 away is invalidTarget; the Nomad, whose pack has no limit, is allowed anywhere on the map', () => {
    const w = u2050World(7, undefined, 300);
    const v = w.make('u2050.Vesper', KILN, 500, 1000);
    const nomad = w.make('u2050.Nomad', 3, 400, 400);
    expect(verdict(w, v, GRAPPLE, { pos: { x: 500 + 499, y: 1000 } })).toBeNull();
    expect(verdict(w, v, GRAPPLE, { pos: { x: 500 + 501, y: 1000 } })).toBe('invalidTarget');
    expect(verdict(w, v, GRAPPLE, { pos: { x: 500, y: 1000 - 501 } })).toBe('invalidTarget');
    expect(verdict(w, nomad, 'u2050.Ability_NomadJetPack', { pos: { x: 2900, y: 2900 } })).toBeNull();
  });

  it('the launch itself refuses a point beyond the range too, and the power is not spent', () => {
    const w = u2050World(7, undefined, 300);
    const v = w.make('u2050.Vesper', KILN, 500, 1000);
    const slot = (): PowerSlot => w.world.powers.slotsOf(v).find((s) => s.def.id === GRAPPLE) as PowerSlot;
    w.run(700);
    const before = rejects(w);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [v.id], power: GRAPPLE, pos: { x: 1100, y: 1000 } } as never);
    w.run(3);
    expect(rejects(w)).toBe(before + 1);
    expect(jetPackOf(v)?.flying()).toBe(false);
    expect(slot().isReady()).toBe(true);
  });
});

describe('Yank: what may be pulled', () => {
  /** A Vesper at (500, 500) and a Levy of hers 50 east of the target spot, so the target is seen. */
  function setup(template: string, dx = 200): { w: U2050World; v: SimObject; t: SimObject } {
    const w = u2050World(8);
    const v = w.make('u2050.Vesper', KILN, 500, 500);
    w.make('u2050.Levy', KILN, 500 + dx - 40, 500);
    const t = w.make(template, ARGENT, 500 + dx, 500);
    w.run(2);
    return { w, v, t };
  }

  it('an enemy infantry unit within 250 is allowed', () => {
    const { w, v, t } = setup('u2050.Warden');
    expect(verdict(w, v, YANK, { obj: t.id })).toBeNull();
  });

  it('an enemy hero is refused (the Wraith)', () => {
    const { w, v, t } = setup('u2050.Wraith');
    expect(verdict(w, v, YANK, { obj: t.id })).toBe('invalidTarget');
  });

  it('an enemy vehicle is refused (the Ram)', () => {
    const { w, v, t } = setup('u2050.Ram');
    expect(verdict(w, v, YANK, { obj: t.id })).toBe('invalidTarget');
  });

  it('an infantry unit 260 away is refused and one 240 away is allowed', () => {
    const far = setup('u2050.Warden', 260);
    expect(verdict(far.w, far.v, YANK, { obj: far.t.id })).toBe('invalidTarget');
    const near = setup('u2050.Warden', 240);
    expect(verdict(near.w, near.v, YANK, { obj: near.t.id })).toBeNull();
  });
});

describe('Flashover: the mark', () => {
  /** A Vesper at (500, 500), a Kiln Ram 100 from a Depot at (700, 500) with the Vesper 200 away, and a second Depot for the control. */
  function setup(): { w: U2050World; v: SimObject; ram: SimObject; depot: SimObject; other: SimObject } {
    const w = u2050World(9);
    const v = w.make('u2050.Vesper', KILN, 500, 500);
    const ram = w.make('u2050.Ram', KILN, 590, 500);
    const depot = w.make('u2050.Depot', ARGENT, 700, 500);
    const other = w.make('u2050.Depot', ARGENT, 590, 640);
    w.run(2);
    return { w, v, ram, depot, other };
  }
  const press = (w: U2050World, v: SimObject, target: SimObject): boolean => {
    for (const s of w.world.powers.slotsOf(v)) if (s.def.id === FLASHOVER) (s as unknown as { setReadyTick(t: number): void }).setReadyTick(w.world.tick);
    const before = rejects(w);
    w.world.enqueue({ type: 'specialPower', player: v.owner, objects: [v.id], power: FLASHOVER, target: target.id } as never);
    w.run(2);
    return rejects(w) === before;
  };

  it('a press marks the target for 300 ticks and then it is gone; a second press on a marked target is refused', () => {
    const { w, v, depot } = setup();
    expect(press(w, v, depot)).toBe(true);
    expect(flashoversOf(w.world)?.marked(depot.id, w.world.tick)).toBe(true);
    expect(verdict(w, v, FLASHOVER, { obj: depot.id })).toBe('invalidTarget');
    w.run(290);
    expect(flashoversOf(w.world)?.marked(depot.id, w.world.tick)).toBe(true);
    w.run(15);
    expect(flashoversOf(w.world)?.marked(depot.id, w.world.tick)).toBe(false);
    expect(flashoversOf(w.world)?.size).toBe(0);
  });

  it('refuses a friendly object, an enemy beyond 300 and the caster itself', () => {
    const { w, v, ram } = setup();
    expect(verdict(w, v, FLASHOVER, { obj: ram.id })).toBe('invalidTarget');
    expect(verdict(w, v, FLASHOVER, { obj: v.id })).toBe('invalidTarget');
    const far = w.make('u2050.Depot', ARGENT, 500, 840);
    w.make('u2050.Levy', KILN, 500, 800);
    w.run(2);
    expect(verdict(w, v, FLASHOVER, { obj: far.id })).toBe('invalidTarget');
  });

  it('a shot of a Kiln Ram at the marked Depot builds no heat; a shot at the other, unmarked Depot does', () => {
    const { w, v, ram, depot, other } = setup();
    expect(press(w, v, depot)).toBe(true);
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [ram.id], target: depot.id } as never);
    w.run(100);
    expect(heatOf(ram)?.heat).toBe(0);
    w.world.enqueue({ type: 'attackObject', player: KILN, objects: [ram.id], target: other.id } as never);
    w.run(100);
    expect(heatOf(ram)?.heat).toBeGreaterThan(0);
  });
});
