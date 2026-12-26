// The live check panel (MK-9): one plain sentence says whether the map plays; the fairness spreads are judged by the analyser's own tolerances (docs/plans/maps-2050.md 4.5).
import { describe, expect, it } from 'vitest';
import type { ValidationView } from '../../src/editor/api';
import { checkModel, fairnessRows, spreadOf, TOLERANCE } from '../../src/editor/ui/check';

const players = [{ index: 1, team: null, start: [0, 0] as [number, number] }, { index: 2, team: null, start: [100, 100] as [number, number] }];
const v = (over: Partial<ValidationView> = {}): ValidationView => ({
  mode: 'fast', logicHash: 'abc', errors: [], warnings: [], skipped: [], ms: 12.4, stale: false, startDistances: [],
  perStart: [{ start: 1, enemyDistance: [1000], supplyDistances: [100, 200], baseArea: 0 }, { start: 2, enemyDistance: [1000], supplyDistances: [100, 200], baseArea: 0 }],
  ...over,
});
const err = (message: string, pos: [number, number] | null = [10, 20]) => ({ code: 'reach', severity: 'error' as const, message, pos });
const warn = (message: string) => ({ code: 'spread', severity: 'warning' as const, message, pos: null });

describe('the verdict', () => {
  it('says in a sentence whether the map plays', () => {
    expect(checkModel({ validation: null, validating: true, players }).headline).toBe('Checking the map…');
    expect(checkModel({ validation: null, validating: false, players }).headline).toBe('Not checked yet');
    expect(checkModel({ validation: v(), validating: false, players })).toMatchObject({ tone: 'ok', headline: 'Ready to test-play', detail: 'Live check, 12 ms.' });
    expect(checkModel({ validation: v({ warnings: [warn('a'), warn('b')] }), validating: false, players })).toMatchObject({ tone: 'warn', headline: 'Playable, with 2 warnings' });
    expect(checkModel({ validation: v({ errors: [err('Start 1 cannot reach start 2')] }), validating: false, players })).toMatchObject({ tone: 'error', headline: '1 problem stops play' });
    expect(checkModel({ validation: v({ errors: [err('x'), err('y')] }), validating: false, players }).headline).toBe('2 problems stop play');
    expect(checkModel({ validation: v({ mode: 'full' }), validating: false, players }).detail).toBe('Full check, 12 ms.');
  });

  it('a check older than the map says so, and says when it is being redone', () => {
    expect(checkModel({ validation: v({ stale: true }), validating: false, players }).detail).toBe('The map changed since this check.');
    expect(checkModel({ validation: v({ stale: true }), validating: true, players }).detail).toBe('The map changed: checking again…');
  });

  it('lists problems before warnings, each with where to go', () => {
    const m = checkModel({ validation: v({ errors: [err('Start 1 cannot reach start 2', [500, 600])], warnings: [warn('Supply spread 7 %')] }), validating: false, players });
    expect(m.findings.map((f) => [f.severity, f.message, f.pos])).toEqual([['error', 'Start 1 cannot reach start 2', [500, 600]], ['warning', 'Supply spread 7 %', null]]);
  });

  it('names what the live check leaves out', () => {
    expect(checkModel({ validation: v({ skipped: ['content', 'base-area'] }), validating: false, players }).skipped).toMatch(/leaves out content, base-area/);
    expect(checkModel({ validation: v(), validating: false, players }).skipped).toBe('');
  });
});

describe('fairness', () => {
  it('spread is how much further the furthest start is than the nearest', () => {
    expect(spreadOf([1000, 1100])).toBeCloseTo(10, 9);
    expect(spreadOf([1000, null])).toBeNull();
    expect(spreadOf([])).toBeNull();
  });

  it('judges the start-to-enemy spread at 5 % and 10 %, and supply at 5 % and 15 %, as the analyser does', () => {
    expect(TOLERANCE).toEqual({ enemy: { warn: 5, error: 10 }, supply: { warn: 5, error: 15 } });
    const at = (enemy2: number, supply2: number) => fairnessRows(v({ perStart: [{ start: 1, enemyDistance: [1000], supplyDistances: [100, 100], baseArea: 0 }, { start: 2, enemyDistance: [enemy2], supplyDistances: [supply2, 100], baseArea: 0 }] }), 2);
    expect(at(1049, 100).map((r) => r.tone).slice(0, 2)).toEqual(['ok', 'ok']);
    expect(at(1051, 104.9)[0]?.tone).toBe('warn');
    expect(at(1101, 114.9).map((r) => r.tone).slice(0, 2)).toEqual(['error', 'warn']);
    expect(at(1000, 115.1)[1]?.tone).toBe('error');
  });

  it('takes the nearest enemy per start, in start order, and leaves base area out until the full check measured it', () => {
    const rows = fairnessRows(v({ perStart: [{ start: 2, enemyDistance: [1300, 900], supplyDistances: [120], baseArea: 0 }, { start: 1, enemyDistance: [950], supplyDistances: [110, 300], baseArea: 0 }] }), 2);
    expect(rows.map((r) => r.label)).toEqual(['Nearest enemy', 'First supply', 'Second supply']);
    expect(rows[0]?.values).toEqual([950, 900]);
    expect(rows[2]?.values).toEqual([300, null]);
    const full = fairnessRows(v({ perStart: [{ start: 1, enemyDistance: [1], supplyDistances: [], baseArea: 12 }, { start: 2, enemyDistance: [1], supplyDistances: [], baseArea: 12 }] }), 2);
    expect(full.map((r) => r.label)).toContain('Base area');
  });

  it('the fairness sentence names what is uneven', () => {
    const uneven = checkModel({ validation: v({ perStart: [{ start: 1, enemyDistance: [1000], supplyDistances: [100, 200], baseArea: 0 }, { start: 2, enemyDistance: [1200], supplyDistances: [100, 200], baseArea: 0 }] }), validating: false, players });
    expect(uneven.fairness?.headline).toBe('Uneven: nearest enemy differs between starts.');
    expect(uneven.fairness?.tone).toBe('error');
    expect(checkModel({ validation: v(), validating: false, players }).fairness?.headline).toBe('Fair: every start is within 1 % of the others.');
    expect(checkModel({ validation: v(), validating: false, players: players.slice(0, 1) }).fairness).toBeNull();
  });
});
