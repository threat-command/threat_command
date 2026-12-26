// State for a map: EA's SparseMatchFinder best-match rule with the map's snow / night conditions.
import { describe, expect, it } from 'vitest';
import type { VisualStateV0 } from '@threat-command/packs';
import { bestStateIndex, forcedConditionWords, mapConditions, orConditionWords } from '../src/map/stateForMap';

const state = (conditions: string[][]): VisualStateV0 => ({
  conditions, model: 'models/x.glb', animations: [], animationMode: 'once', animationFlags: [], speedRange: [1, 1],
  hiddenNodes: [], transitionKey: null, finishKey: null, turrets: [],
});
const part = (conds: string[][][], ignoreConditions: string[] = [], defaultState = 0) => ({ states: conds.map(state), ignoreConditions, defaultState });

describe('mapConditions', () => {
  it('snow follows the weather, night follows the time of day (ForceModelsToFollow* = Yes in stock)', () => {
    expect([...mapConditions({ weather: 'normal', timeOfDay: 'morning' })]).toEqual([]);
    expect([...mapConditions({ weather: 'snowy', timeOfDay: 'afternoon' })]).toEqual(['snow']);
    expect([...mapConditions({ weather: 'normal', timeOfDay: 'night' })]).toEqual(['night']);
    expect([...mapConditions({ weather: 'snowy', timeOfDay: 'night' })].sort()).toEqual(['night', 'snow']);
  });
  it('an object can carry the flag by itself', () => {
    expect([...mapConditions({ weather: 'normal', timeOfDay: 'morning', objectSnow: true })]).toEqual(['snow']);
    expect([...mapConditions({ weather: 'normal', timeOfDay: 'evening', objectNight: true })]).toEqual(['night']);
  });
  it('an object flag of false forces the condition off, null leaves the map default (objectWeather / objectTime = 1)', () => {
    expect([...mapConditions({ weather: 'snowy', timeOfDay: 'night', objectSnow: false, objectNight: false })]).toEqual([]);
    expect([...mapConditions({ weather: 'snowy', timeOfDay: 'night', objectSnow: null, objectNight: null })].sort()).toEqual(['night', 'snow']);
  });
});

describe('bestStateIndex', () => {
  const tree = part([[[]], [['snow']], [['night']], [['snow', 'night']]]);

  it('a normal day map shows the default state', () => {
    expect(bestStateIndex(tree, new Set())).toBe(0);
    expect(bestStateIndex(part([[['damaged']], [[]]], [], 1), new Set())).toBe(1);
  });

  it('a snowy map picks the snow state; a night map the night state; both picks the state that has both', () => {
    expect(bestStateIndex(tree, new Set(['snow']))).toBe(1);
    expect(bestStateIndex(tree, new Set(['night']))).toBe(2);
    expect(bestStateIndex(tree, new Set(['snow', 'night']))).toBe(3);
  });

  it('with no state for the condition the default wins over states for other conditions', () => {
    const p = part([[['damaged']], [[]], [['reallyDamaged']]], [], 1);
    expect(bestStateIndex(p, new Set(['snow']))).toBe(1);   // yes 0, extra 0 beats extra 1
  });

  it('ties on matches go to fewer extraneous flags, then to the first found', () => {
    const p = part([[['night', 'damaged']], [['night']], [['night']]]);
    expect(bestStateIndex(p, new Set(['night']))).toBe(1);  // extra 0 beats extra 1; the later identical state does not replace
    const q = part([[['snow']], [['night']]]);
    expect(bestStateIndex(q, new Set(['snow', 'night']))).toBe(0); // both match 1 with 0 extra: first stays
  });

  it('inside a state the OR sets are visited last to first, so an equal later set does not displace the winning one', () => {
    const p = part([[[]], [['night', 'x'], ['night']]]);
    expect(bestStateIndex(p, new Set(['night']))).toBe(1);
  });

  it('ignored conditions never count', () => {
    expect(bestStateIndex(part([[[]], [['snow']]], ['snow']), new Set(['snow']))).toBe(0);
  });

  it('a part with no states yields -1', () => {
    expect(bestStateIndex(part([]), new Set(['snow']))).toBe(-1);
  });
});

describe('forced condition words (the sim\'s objects follow the map\'s time of day and weather)', () => {
  const bit = (n: string): number | undefined => ({ night: 3, snow: 37 } as Record<string, number>)[n];
  it('night sets its bit, snow sets its bit in the second word, a day on a normal map sets none', () => {
    expect([...(forcedConditionWords({ weather: 'normal', timeOfDay: 'night' }, bit) ?? [])]).toEqual([8, 0, 0, 0]);
    expect([...(forcedConditionWords({ weather: 'snowy', timeOfDay: 'morning' }, bit) ?? [])]).toEqual([0, 32, 0, 0]);
    expect([...(forcedConditionWords({ weather: 'snowy', timeOfDay: 'night' }, bit) ?? [])]).toEqual([8, 32, 0, 0]);
    expect(forcedConditionWords({ weather: 'normal', timeOfDay: 'afternoon' }, bit)).toBeNull();
  });
  it('ORs into the snapshot words without touching them', () => {
    const snap = new Uint32Array([1, 2, 0, 0]);
    const out = new Uint32Array(4);
    const merged = orConditionWords(snap, new Uint32Array([8, 32, 0, 0]), out);
    expect([...merged]).toEqual([9, 34, 0, 0]);
    expect([...snap]).toEqual([1, 2, 0, 0]);
    expect(orConditionWords(snap, null, out)).toBe(snap);
  });
});
