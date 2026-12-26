// A page that reloads to recover from a context loss starts at the quality rung the last page had (or the floor the loss set), not back at the top
// (render/adaptiveQuality.ts `resume`, save/contextResume.ts `rememberQuality`).
import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, ladderFor } from '../src/render/adaptiveQuality';
import { QUALITY_DEVICE_MAX_AGE_MS, QUALITY_MAX_AGE_MS, deviceCarry, recallQuality, rememberQuality } from '../src/save/contextResume';
import type { ResumeStore } from '../src/save/contextResume';

const actions = { setRenderScale: () => undefined, setSamples: () => undefined, setShadows: () => undefined, setPost: () => undefined, setParticleShare: () => undefined };
const memory = (): ResumeStore => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: (k) => { data.delete(k); } };
};

describe('adaptive quality resume', () => {
  it('starts at the rung the last page had, never back at the top, and keeps the floor', () => {
    const q = new AdaptiveQuality(actions, true, { startGraceMs: 0 });
    q.resume('scale 70%', 'scale 70%');
    expect(q.current.name).toBe('scale 70%');
    expect(q.snapshot().floor).toBe(4);
    expect(q.carry()).toEqual({ rung: 'scale 70%', floor: 'scale 70%' });
    let t = 0;
    while (t < 60_000) { t += 16.7; q.frame(16.7, t); }
    expect(q.level).toBeGreaterThanOrEqual(4); // calm frames never walk back up past the floor
  });

  it('takes the floor when it is lower than the rung (a loss at the rung in use)', () => {
    const q = new AdaptiveQuality(actions, true);
    q.resume('full', 'scale 85%');
    expect(q.current.name).toBe('scale 85%');
  });

  it('a session that carried the removed rung "scale 55%" lands on the 70% floor', () => {
    const q = new AdaptiveQuality(actions, true);
    q.resume('scale 55%', 'scale 55%');
    expect(q.current.name).toBe('scale 70%');
  });

  it('ignores names the page ladder lacks (another pixel ratio), and a disabled governor', () => {
    const hi = new AdaptiveQuality(actions, true, { ladder: ladderFor(2) });
    hi.resume('full + MSAA 4x', 'full + MSAA 4x');
    expect(hi.level).toBe(0);
    const off = new AdaptiveQuality(actions, false);
    off.resume('scale 70%', 'scale 70%');
    expect(off.level).toBe(0);
  });
});

describe('the quality a reloaded page starts at', () => {
  it('is kept for the tab, read back more than once, and dropped when an hour old or unreadable', () => {
    const s = memory();
    expect(recallQuality(s, 5000)).toBeNull();
    expect(rememberQuality(s, { rung: 'scale 55%', floor: 'scale 70%', at: 1000 })).toBe(true);
    expect(recallQuality(s, 2000)).toEqual({ rung: 'scale 55%', floor: 'scale 70%', at: 1000 });
    expect(recallQuality(s, 3000)).not.toBeNull();
    expect(recallQuality(s, 1000 + QUALITY_MAX_AGE_MS + 1)).toBeNull();
    s.setItem('gen.contextResume.quality.v1', '{nope');
    expect(recallQuality(s, 2000)).toBeNull();
  });
});

describe('the quality a new tab starts at after a loss (the tab was killed and the game reopened)', () => {
  it('starts at the floor the loss set, not at the rung that failed, for a day and no longer', () => {
    const device = memory();
    const lost = { rung: 'scale 70%', floor: 'full', at: 1000 };
    expect(deviceCarry(lost)).toEqual({ rung: 'full', floor: 'full', at: 1000 });
    rememberQuality(device, deviceCarry(lost));
    const fresh = recallQuality(device, 2 * 60 * 60_000, QUALITY_DEVICE_MAX_AGE_MS);
    expect(fresh).toEqual({ rung: 'full', floor: 'full', at: 1000 });
    const q = new AdaptiveQuality(actions, true);
    q.resume(fresh!.rung, fresh!.floor);
    expect(q.current.name).toBe('full');
    // the tab's own hour is too short for this, the device's day is not; past the day it is gone
    expect(recallQuality(device, 2 * 60 * 60_000)).toBeNull();
    expect(recallQuality(device, 1000 + QUALITY_DEVICE_MAX_AGE_MS + 1, QUALITY_DEVICE_MAX_AGE_MS)).toBeNull();
  });
});
