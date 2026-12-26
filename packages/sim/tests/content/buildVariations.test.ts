// Build variations (GLA milestone phase 0, decision G-D2; EA `ThingFactory::newObject`, ThingFactory.cpp:310-317 and `ThingTemplate::isEquivalentTo`, ThingTemplate.cpp:1480-1520):
// a template with variations is created as ONE of them, drawn with the logic stream before any module exists; a parent and its chassis count as one type.
import { describe, expect, it } from 'vitest';
import { canBuildMoreOfType } from '../../src/commands/availability';
import { countCompleted } from '../../src/player/economy';
import { compileContent, equivalentDefs, isEquivalentTemplate } from '../../src';
import type { RulesetInput } from '../../src';
import { glaRuleset } from '../fixtures/glaEngine';
import { glaWorld } from '../fixtures/glaWorld';

const CHASSIS = ['fxg.TechnicalOne', 'fxg.TechnicalTwo', 'fxg.TechnicalThree'];

describe('World.create with build variations', () => {
  it('never makes the parent: every Technical is one of its three chassis, and over 30 seeds all three appear', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const g = glaWorld({ seed });
      const t = g.spawn('fxg.Technical', 1, 100, 100);
      expect(CHASSIS, `seed ${seed}`).toContain(t.template.id);
      seen.add(t.template.id);
    }
    expect([...seen].sort()).toEqual([...CHASSIS].sort());
  });

  it('the draw comes from the logic stream: the world seed decides the chassis, and a second Technical is a second draw', () => {
    const pick = (seed: number): string[] => {
      const g = glaWorld({ seed });
      return [g.spawn('fxg.Technical', 1, 100, 100).template.id, g.spawn('fxg.Technical', 1, 200, 100).template.id];
    };
    expect(pick(4)).toEqual(pick(4)); // deterministic
    const all = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) all.add(pick(seed).join('+'));
    expect(all.size).toBeGreaterThan(3); // not one fixed choice
  });

  it('a template without variations draws nothing: the logic rng does not move', () => {
    const g = glaWorld({ seed: 5 });
    const before = g.world.rng.getState();
    g.spawn('fx.Tank', 1, 100, 100);
    expect(g.world.rng.getState()).toEqual(before);
    g.spawn('fxg.Technical', 1, 200, 100);
    expect(g.world.rng.getState()).not.toEqual(before);
  });

  it('the chassis is built complete and in the event: objectCreated names the chassis, not the parent', () => {
    const g = glaWorld({ seed: 2 });
    const t = g.world.create('fxg.Technical', 1, { x: 100, y: 100, z: 0 }, 0);
    const ev = g.step(1).filter((e) => e.type === 'objectCreated');
    expect(ev).toEqual([expect.objectContaining({ id: t.id, template: t.template.id })]);
    expect(CHASSIS).toContain(t.template.id);
  });
});

describe('isEquivalentTemplate (ThingTemplate::isEquivalentTo)', () => {
  const content = compileContent(glaRuleset());
  it('a parent and each of its chassis are one type, either way round; two chassis are not; unrelated templates are not', () => {
    for (const c of CHASSIS) {
      expect(isEquivalentTemplate(content, 'fxg.Technical', c), c).toBe(true);
      expect(isEquivalentTemplate(content, c, 'fxg.Technical'), c).toBe(true);
    }
    expect(isEquivalentTemplate(content, 'fxg.TechnicalOne', 'fxg.TechnicalTwo')).toBe(false);
    expect(isEquivalentTemplate(content, 'fxg.Technical', 'fx.Tank')).toBe(false);
    expect(isEquivalentTemplate(content, 'fx.Tank', 'fx.Tank')).toBe(true);
    expect(isEquivalentTemplate(content, 'nope', 'nope')).toBe(true);
    expect(isEquivalentTemplate(content, 'nope', 'fx.Tank')).toBe(false);
  });

  it('a reskin and its parent, and two reskins of one parent, are one type when the template records the parent', () => {
    const t = (id: string, reskinnedFrom: string | null) => ({ ...(content.template('fx.Tank') as object), id, reskinnedFrom } as never);
    const parent = t('p', null);
    const a = t('a', 'p');
    const b = t('b', 'p');
    expect(equivalentDefs(a, parent)).toBe(true);
    expect(equivalentDefs(parent, a)).toBe(true);
    expect(equivalentDefs(a, b)).toBe(true);
    expect(equivalentDefs(t('c', 'q'), a)).toBe(false);
  });
});

describe('counting by equivalence', () => {
  it('a prerequisite on the parent is met by a chassis (countCompleted), and the chassis uses up the parent\'s simultaneous limit', () => {
    const limited = (r: RulesetInput): RulesetInput => ({ ...r, objects: (r.objects ?? []).map((o) => (o.id === 'fxg.Technical' ? { ...o, maxSimultaneousOfType: 1, buildable: 'yes' as const } : o)) });
    const g = glaWorld({ ruleset: limited, seed: 3 });
    const parent = g.world.content.template('fxg.Technical')!;
    expect(countCompleted(g.world, 1, 'fxg.Technical')).toBe(0);
    expect(canBuildMoreOfType(g.world, 1, parent)).toBe(true);
    g.spawn('fxg.Technical', 1, 100, 100);
    expect(countCompleted(g.world, 1, 'fxg.Technical')).toBe(1);
    expect(canBuildMoreOfType(g.world, 1, parent)).toBe(false);
    expect(countCompleted(g.world, 2, 'fxg.Technical')).toBe(0);
  });
});
