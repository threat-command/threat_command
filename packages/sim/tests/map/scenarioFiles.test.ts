// The two scenario files WP-B authors parse, validate, and build their maps through fromSimMap. The scenario
// runner's default map builder only knows `flat`; the integration step passes `fromSimMap` for the other recipes.

import { readFileSync } from 'node:fs';
import { validateScenario, validateSimMap } from '@threat-command/packs/sim';
import type { ScenarioV0 } from '@threat-command/packs/sim';
import { describe, expect, it } from 'vitest';
import { fromSimMap } from '../../src/map/fromSimMap';

const dir = new URL('../../scenarios/synthetic/', import.meta.url);
const load = (name: string): ScenarioV0 => JSON.parse(readFileSync(new URL(name, dir), 'utf8')) as ScenarioV0;

describe.each(['chokepoint.json', 'heli-ridge.json'])('%s', (name) => {
  const sc = load(name);

  it('is a valid gen.scenario/0', () => {
    expect(validateScenario(sc).errors).toEqual([]);
  });

  it('has a map recipe that validates and builds', () => {
    const recipe = (sc.map as { synthetic: unknown }).synthetic;
    const file = { schema: 'gen.sim-map/0', id: sc.id, recipe };
    expect(validateSimMap(file).errors).toEqual([]);
    const m = fromSimMap(file);
    expect(m.extent.hi.x).toBeGreaterThan(0);
  });

  it('only refers to objects it declares', () => {
    const refs = new Set(sc.objects.map((o) => o.ref));
    for (const c of sc.commands) for (const r of c.objects ?? []) expect(refs.has(r)).toBe(true);
    for (const e of sc.expect ?? []) if ('ref' in e) expect(refs.has(e.ref)).toBe(true);
  });
});

describe('chokepoint.json geometry', () => {
  it('has a six-cell gap in the wall column', () => {
    const r = (load('chokepoint.json').map as { synthetic: { gapFrom: number; gapTo: number; x: number } }).synthetic;
    expect((r.gapTo - r.gapFrom) / 10).toBe(6);
    expect(r.x).toBe(300);
  });
});
