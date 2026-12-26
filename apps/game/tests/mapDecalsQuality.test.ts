// The lowest quality rung leaves out the map decals' `fine` kinds; no other rung does.
import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, QUALITY_LADDER } from '../src/render/adaptiveQuality';

describe('map decals on the quality ladder', () => {
  it('only the last rung drops the fine decals', () => {
    const last = QUALITY_LADDER.length - 1;
    QUALITY_LADDER.forEach((l, i) => expect(l.fineDecals ?? true, l.name).toBe(i !== last));
    expect(QUALITY_LADDER[last]?.name).toBe('few particles');
  });

  it('stepping onto that rung tells the host, once, and leaving it tells it back', () => {
    const calls: boolean[] = [];
    const q = new AdaptiveQuality({ setRenderScale: () => undefined, setSamples: () => undefined, setShadows: () => undefined, setParticleShare: () => undefined, setPost: () => undefined, setFineDecals: (on) => calls.push(on) }, false, { ladder: QUALITY_LADDER });
    (q as unknown as { apply(level: number, now: number): void }).apply(QUALITY_LADDER.length - 2, 0);
    expect(calls).toEqual([]);
    (q as unknown as { apply(level: number, now: number): void }).apply(QUALITY_LADDER.length - 1, 1);
    expect(calls).toEqual([false]);
    (q as unknown as { apply(level: number, now: number): void }).apply(QUALITY_LADDER.length - 2, 2);
    expect(calls).toEqual([false, true]);
  });
});
