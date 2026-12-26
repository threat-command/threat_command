// Milestone 7 WP-A, acceptance AC2 and AC3: an overlay changes a scenario's outcome as predicted, and taking the overlay away gives back the base twin's golden
// hashes and content hash, byte for byte (the revert is proven on every pair). The expectations of each file are hand-derived in its description.
import { describe, expect, it } from 'vitest';
import { havePacks, load, run, withoutOverlays } from './m7';

const PAIRS: [dir: 'synthetic' | 'zh', overlay: string, base: string][] = [
  ['synthetic', 'm7-cost-overlay', 'm7-cost-base'],
  ['synthetic', 'm7-range-overlay', 'm7-range-base'],
  ['synthetic', 'm7-live-damage', 'm7-live-damage-base'],
  ['synthetic', 'm7-live-revert', 'm7-live-damage-base'],
  ['zh', 'm7-crusader-cost', 'm7-crusader-cost-base'],
  ['zh', 'm7-tomahawk-range', 'm7-tomahawk-range-base'],
  ['zh', 'm7-live-damage', 'm7-live-damage-base'],
];

describe.each(PAIRS)('%s/%s against %s', (dir, overlayName, baseName) => {
  const skip = dir === 'zh' && !havePacks && process.env.GEN_REAL_REQUIRED !== '1';
  const it_ = skip ? it.skip : it;

  it_('the pack is there (fails under GEN_REAL_REQUIRED=1 when it is not)', () => {
    if (dir === 'zh') expect(havePacks).toBe(true);
  });

  it_('every expectation and every recorded hash of the overlay scenario holds', () => {
    const r = run(load(dir, overlayName));
    expect([...r.checks.filter((c) => !c.ok).map((c) => `${c.check}: ${c.detail}`), ...(r.hashCheck !== null && !r.hashCheck.ok ? [r.hashCheck.detail] : [])]).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.hashCheck?.ok).toBe(true);
    expect(load(dir, overlayName).hashes?.values.length ?? 0).toBeGreaterThan(0);
  });

  it_('with its overlay removed it reproduces the base twin\'s golden hashes and content hash', () => {
    const base = load(dir, baseName);
    const reverted = run({ ...withoutOverlays(load(dir, overlayName)), expect: [] });
    expect(reverted.hashes.values).toEqual(base.hashes?.values);
    const twin = run(base);
    expect(reverted.contentHash).toBe(twin.contentHash);
    expect(reverted.finalHash).toBe(twin.finalHash);
    expect(base.hashes?.values.length ?? 0).toBeGreaterThan(0);
  });
});

describe('m7-live-revert', () => {
  it('apply then revert keeps the base hashes', () => {
    const revert = load('synthetic', 'm7-live-revert');
    const base = load('synthetic', 'm7-live-damage-base');
    expect(revert.commands.filter((c) => c.type === 'overlay.apply')).toHaveLength(2);
    expect(revert.hashes?.values).toEqual(base.hashes?.values);
    const r = run(revert);
    expect(r.hashes.values).toEqual(base.hashes?.values);
    expect(r.liveContent.map((l) => l.liveDiffHash)).toEqual([null, null]);
    expect(r.eventCounts.overlayApplied).toBe(2);
  });
});

describe('m7-live-damage: the hashes before the apply are the base run\'s', () => {
  it('ticks below 100 are identical, the first hash after the change differs, and the content state says why', () => {
    const live = load('synthetic', 'm7-live-damage');
    const base = load('synthetic', 'm7-live-damage-base');
    const every = live.hashes?.every ?? 30;
    const before = Math.floor(99 / every); // hashes at 30, 60, 90
    expect(live.hashes?.values.slice(0, before)).toEqual(base.hashes?.values.slice(0, before));
    expect(live.hashes?.values[before]).not.toBe(base.hashes?.values[before]); // tick 120: the content differs from the start content now (a diff word joins the hash)
    expect(before).toBe(3);
  });
});
