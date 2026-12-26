// The Milestone 6 parts wiring (phase 0): fragments A..D compose into `realParts` after the M5 ones; the controller factory is the first non-null answer.
import { describe, expect, it } from 'vitest';
import type { Controller, PartsFragmentProvider, SimContent } from '../../src';
import { M6_FRAGMENTS, compileContent, composeParts, createSim, flat, m5Parts, m6Parts, realParts } from '../../src';

const content = (): SimContent => compileContent({ objects: [] });
const ctl = (player: number): Controller => ({ player, update: () => undefined, writeHash: () => undefined });

describe('m6Parts', () => {
  it('has the four work-package fragments in order A, B, C, D', () => {
    expect(M6_FRAGMENTS).toHaveLength(4);
  });

  it('carries the factories the work packages have ported (WP-B: the full ai.jet always, parkingPlace / countermeasures / assistedTargeting for content that configures them; WP-C: the ground module factories; WP-D: stealth), no services, and A\'s controller factory', () => {
    const merged = m6Parts(content());
    expect(merged.factories.map((f) => f.type)).toEqual(expect.arrayContaining([
      'ai.jet', 'stealth',
      'flammable', 'fireWeapon.periodic', 'death.fireWeapon', 'squish', 'horde', 'propagandaTower', 'container.heal', 'autoFindHealing',
      'onCreate.veterancy', 'onCreate.lockWeapon',
    ]));
    expect(merged.services).toEqual({});
    expect(merged.controllers).toBeDefined();
  });

  it('realParts includes the M6 controller factory and the M5 parts unchanged', () => {
    const c = content();
    const parts = realParts(flat(20, 20), c);
    expect(parts.controllers).toBeDefined();
    expect(parts.factories.map((f) => f.type)).toEqual(expect.arrayContaining(m5Parts(c).factories.map((f) => f.type)));
  });
});

describe('composeParts controllers', () => {
  const world = createSim({ seed: 1, content: content(), map: flat(20, 20), players: [] });
  const cfg = { difficulty: 'normal' as const };

  it('has none when no fragment has any', () => {
    expect(composeParts(content(), [() => ({}), () => ({ factories: [] })]).controllers).toBeUndefined();
  });

  it('asks the fragments in order and returns the first non-null answer; null from all is null', () => {
    const asked: string[] = [];
    const mk = (name: string, answer: Controller | null): PartsFragmentProvider => () => ({ controllers: (p) => (asked.push(`${name}:${p}`), answer) });
    const first = ctl(2);
    const composed = composeParts(content(), [mk('a', null), mk('b', first), mk('c', ctl(2))]);
    expect(composed.controllers?.(2, cfg, world)).toBe(first);
    expect(asked).toEqual(['a:2', 'b:2']); // c is never asked
    asked.length = 0;
    expect(composeParts(content(), [mk('a', null), mk('b', null)]).controllers?.(2, cfg, world)).toBeNull();
    expect(asked).toEqual(['a:2', 'b:2']);
  });
});
