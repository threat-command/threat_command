// The kind of a WebGL loss, from the contexts' loss times (flight/lossKind.ts). Hardcoded expectations: each case is a story the real browser can tell.
import { describe, expect, it } from 'vitest';
import { classifyLoss } from '../src/flight/lossKind';
import type { ContextFact } from '../src/flight/lossKind';
import type { FlightProbe } from '@threat-command/client/report/model';

const ctx = (id: number, madeAtMs: number, lostAtMs: number | null, extra: Partial<ContextFact> = {}): ContextFact => ({ id, role: id === 1 ? 'main-view' : `c${id}`, madeAtMs, lostAtMs, forced: false, probe: false, ...extra });
const probe = (outcome: FlightProbe['outcome'], afterLossMs: number | null = 50): FlightProbe => ({ atMs: 1, afterLossMs, outcome });

describe('classifyLoss', () => {
  it('no loss is none', () => {
    const v = classifyLoss([ctx(1, 10, null), ctx(2, 20, null)]);
    expect(v).toMatchObject({ kind: 'none', lostCount: 0, contextCount: 2, firstLostAtMs: null });
  });

  it('every context lost in the same moment is the GPU process', () => {
    const v = classifyLoss([ctx(1, 10, 5000), ctx(2, 20, 5003), ctx(3, 30, 5040)]);
    expect(v).toMatchObject({ kind: 'gpu-process-lost', lostCount: 3, liveBefore: 3, spreadMs: 40, firstLostAtMs: 5000 });
    expect(v.summary).toContain('main-view#1');
  });

  it('one of several lost while the rest stay up is a single context', () => {
    const v = classifyLoss([ctx(1, 10, 5000), ctx(2, 20, null), ctx(3, 30, null)]);
    expect(v).toMatchObject({ kind: 'single-context-lost', lostCount: 1, liveBefore: 3 });
  });

  it('the oldest of sixteen lost alone is an eviction, the newest of sixteen is not', () => {
    const sixteen = (lostId: number): ContextFact[] => Array.from({ length: 16 }, (_, i) => ctx(i + 1, 10 + i, i + 1 === lostId ? 9000 : null));
    expect(classifyLoss(sixteen(1))).toMatchObject({ kind: 'evicted', lostCount: 1, liveBefore: 16 });
    expect(classifyLoss(sixteen(16)).kind).toBe('single-context-lost');
  });

  it('a page with one context cannot tell; a refused new context makes it blocked', () => {
    expect(classifyLoss([ctx(1, 10, 100)]).kind).toBe('sole-context-lost');
    expect(classifyLoss([ctx(1, 10, 100)], [probe('no-context'), probe('lost-at-once', 1000)])).toMatchObject({ kind: 'webgl-blocked' });
    const ok = classifyLoss([ctx(1, 10, 100)], [probe('ok')]);
    expect(ok.kind).toBe('sole-context-lost');
    expect(ok.summary).toContain('still be made');
  });

  it('a probe made before any loss says nothing about a block', () => {
    expect(classifyLoss([ctx(1, 10, 100)], [probe('no-context', null)]).kind).toBe('sole-context-lost');
  });

  it('a loss the page asked for is forced, and the recorder\'s own throwaway contexts are not counted', () => {
    expect(classifyLoss([ctx(1, 10, 100, { forced: true })]).kind).toBe('forced-by-page');
    const v = classifyLoss([ctx(1, 10, null), ctx(2, 20, 7000, { probe: true }), ctx(3, 30, 7001, { probe: true })]);
    expect(v.kind).toBe('none');
    expect(v.contextCount).toBe(1);
  });

  it('some of several lost together, not the oldest, is a partial loss', () => {
    const v = classifyLoss([ctx(1, 10, null), ctx(2, 20, 4000), ctx(3, 30, 4100), ctx(4, 40, null)]);
    expect(v).toMatchObject({ kind: 'partial-loss', lostCount: 2, liveBefore: 4 });
  });

  it('losses far apart are separate bursts: the first decides the kind', () => {
    const v = classifyLoss([ctx(1, 10, 1000), ctx(2, 20, 60_000), ctx(3, 30, null)]);
    expect(v).toMatchObject({ kind: 'single-context-lost', lostCount: 1, firstLostAtMs: 1000 });
  });
});
