// The adaptive quality governor (render/adaptiveQuality.ts): the order of the cuts (render scale, then shadows, then particles), when it steps down and back up, its backoff, and what
// switching it off does. Pure logic with an injected clock; the heavy-battle browser proof is in docs/client/context-loss.md.
import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, QUALITY_LADDER, ladderFor, qualityDownNotice, type QualityLevel, type QualityOptions } from '../src/render/adaptiveQuality';

/** The start-of-match grace is off unless a test asks for it, so the other cases judge from the first frame. */
function rig(enabled = true, opts: QualityOptions = { startGraceMs: 0 }) {
  const log: string[] = [];
  /** The rungs `steppedDown` was told about, in order (the HUD's "Graphics lowered" line, one per call). */
  const notices: string[] = [];
  const q = new AdaptiveQuality({
    setRenderScale: (s) => log.push(`scale ${s}`), setSamples: (n) => log.push(`samples ${n}`), setShadows: (on) => log.push(`shadows ${on}`), setPost: (p) => log.push(`post ${p.bloom ? 'b' : '-'}${p.grain ? 'g' : '-'}${p.ao ? 'a' : '-'}${p.contact ? 'c' : '-'}`), setParticleShare: (s) => log.push(`particles ${s}`),
    steppedDown: (l) => notices.push(l.name),
  }, enabled, opts);
  let t = 0;
  /** `seconds` of frames, `ms` each. */
  const run = (seconds: number, ms: number): void => { const end = t + seconds * 1000; while (t < end) { t += ms; q.frame(ms, t); } };
  return { q, log, notices, run, now: () => t };
}

describe('adaptive quality: stepping down', () => {
  it('holds full quality while frames run at the display rate', () => {
    const r = rig();
    r.run(30, 16.7);
    expect(r.q.level).toBe(0);
    expect(r.log).toEqual([]);
  });

  it('drops supersampling, then MSAA, then cuts the render scale, then the shadows, then the particles, as frames stay slow', () => {
    const r = rig();
    r.run(80, 50); // 20 fps, steadily
    expect(r.log).toEqual(['scale 1', 'samples 4', 'samples 1', 'scale 0.85', 'post b--c', 'scale 0.7', 'shadows false', 'post b---', 'particles 0.5', 'particles 0.2', 'post ----']);
    expect(r.q.level).toBe(QUALITY_LADDER.length - 1);
    expect(r.q.snapshot().steps.down).toBe(7);
  });

  it('does not step down twice in a row: the new level gets time to show its effect', () => {
    const r = rig();
    r.run(2.3, 50);
    expect(r.q.level).toBe(1);
    r.run(1.0, 50);
    expect(r.q.level).toBe(1);
  });

  it('does not judge the first 8 s of a match (shader compiles and model uploads)', () => {
    const r = rig(true, {});
    r.run(7, 60);
    expect(r.q.level).toBe(0);
    r.run(3, 60);
    expect(r.q.level).toBe(1);
  });

  it('a single stalled frame (a model or shader arriving) does not step down', () => {
    const r = rig();
    r.run(5, 16.7);
    r.q.frame(480, r.now() + 480);
    r.run(5, 16.7);
    expect(r.q.level).toBe(0);
  });

  it('steps down at once for a second stall within 4 s (the run of stalls that gets a GPU reset), whatever the average', () => {
    const r = rig();
    r.run(5, 16.7);
    r.q.frame(480, r.now() + 480);
    r.run(2, 16.7);
    r.q.frame(480, r.now() + 480);
    expect(r.q.level).toBe(1);
  });

  it('a short burst of slow frames in otherwise fast play does not step down', () => {
    const r = rig();
    r.run(10, 16.7);
    r.run(0.4, 60);
    r.run(10, 16.7);
    expect(r.q.level).toBe(0);
  });
});

describe('adaptive quality: stepping back up', () => {
  it('walks back up one level at a time after 20 s of frames at the display rate, in the reverse order', () => {
    const r = rig();
    r.run(80, 50);
    r.log.length = 0;
    r.run(24, 16.7);
    expect(r.q.level).toBe(QUALITY_LADDER.length - 2);
    expect(r.log).toEqual(['particles 0.5', 'post b---']);
    r.run(60, 16.7);
    expect(r.q.level).toBeLessThanOrEqual(QUALITY_LADDER.length - 4);
    r.run(260, 16.7);
    expect(r.q.level).toBe(0);
    expect(r.log.filter((l) => !l.startsWith('post')).slice(-4)).toEqual(['scale 1', 'samples 4', 'scale 2', 'samples 1']);   // back to full density, then MSAA, then supersampled (no MSAA)
  });

  it('does not step up or down while frames of 28 ms sit between the climb bar and the slow bar', () => {
    const r = rig();
    r.run(5, 50);
    expect(r.q.level).toBeGreaterThan(0);
    const level = r.q.level;
    r.run(60, 28); // above the climb bar (25 ms since 2026-12-13; it was 18 ms), under the slow bar
    expect(r.q.level).toBe(level);
  });

  it('doubles its wait after a step up that did not hold, so it does not oscillate', () => {
    const r = rig();
    r.run(5, 50); // level 1 or 2
    const before = r.q.snapshot().upWaitMs;
    r.run(before / 1000 + 4, 16.7); // up
    r.run(4, 50); // and slow again at once: it did not hold
    expect(r.q.snapshot().upWaitMs).toBe(before * 2);
  });
});

describe('adaptive quality: the top rungs', () => {
  it('starts supersampled 2x; the next rung is the screen density with 4x MSAA', () => {
    expect(QUALITY_LADDER[0]).toMatchObject({ renderScale: 2, samples: 1 });
    expect(QUALITY_LADDER[1]).toMatchObject({ renderScale: 1, samples: 4 });
    expect(QUALITY_LADDER[2]).toMatchObject({ renderScale: 1, samples: 1 });
  });
});

describe('adaptive quality: the switch', () => {
  it('does nothing while off, however slow the frames', () => {
    const r = rig(false);
    r.run(30, 100);
    expect(r.q.level).toBe(0);
    expect(r.log).toEqual([]);
  });

  it('switching off restores full quality; switching on again starts from there', () => {
    const r = rig();
    r.run(80, 50);
    r.log.length = 0;
    r.q.setEnabled(false, r.now());
    expect(r.q.level).toBe(0);
    expect(r.log).toEqual(['scale 2', 'shadows true', 'particles 1', 'post bgac']);
    r.run(5, 16.7);
    expect(r.q.level).toBe(0);
    r.q.setEnabled(true, r.now());
    r.run(10, 50);
    expect(r.q.level).toBeGreaterThan(0);
  });
});

describe('adaptive quality: facts for the issue report', () => {
  it('reports when the last step was and the slowest frame of the window', () => {
    const r = rig();
    expect(r.q.snapshot().lastStepAt).toBeNull();
    r.run(5, 16.7);
    r.q.frame(120, r.now() + 1);
    expect(r.q.snapshot().worstMs).toBe(120);
    r.run(10, 50);
    const at = r.q.snapshot().lastStepAt;
    expect(at).not.toBeNull();
    expect(at as number).toBeGreaterThan(5000);
    expect(at as number).toBeLessThanOrEqual(r.now());
  });
});

describe('adaptive quality: after a context loss (2026-10-25 reports)', () => {
  const rigLoss = (opts: QualityOptions = {}) => rig(true, { startGraceMs: 0, ...opts });

  it('a loss at the top rung takes the session to the rung below it with the first frame after the recovery, and never back up', () => {
    const r = rigLoss();
    r.run(5, 16.7);
    r.q.noteLoss();
    expect(r.q.level).toBe(0); // the context is gone: nothing is set until frames resume
    expect(r.log).toEqual([]);
    r.run(0.1, 16.7);
    expect(r.q.level).toBe(1);
    expect(r.log).toEqual(['scale 1', 'samples 4']);
    r.run(600, 16.7); // ten calm minutes
    expect(r.q.level).toBe(1);
    expect(r.log).toEqual(['scale 1', 'samples 4']); // and was never set back to the supersampled rung, even for a frame
    expect(r.q.snapshot().floor).toBe(1);
  });

  it('a loss at a lower rung takes the rung below that one, and calm play climbs back no higher than it', () => {
    const r = rigLoss();
    r.run(5, 50); // slow: steps to 'full + MSAA 4x' then 'full' ...
    const inUse = r.q.level;
    expect(inUse).toBeGreaterThanOrEqual(2);
    r.q.noteLoss();
    r.run(0.1, 50);
    expect(r.q.level).toBe(inUse + 1);
    r.run(900, 16.7);
    expect(r.q.level).toBe(inUse + 1);
  });

  it('a second loss before any frame was drawn does not push the floor further (the lower rung has not been tried)', () => {
    const r = rigLoss();
    r.run(5, 16.7);
    r.q.noteLoss();
    r.q.noteLoss();
    r.run(0.1, 16.7);
    expect(r.q.level).toBe(1);
    r.q.noteLoss(); // now a loss ON the lower rung
    r.run(0.1, 16.7);
    expect(r.q.level).toBe(2);
  });

  it('a governor that is switched off ignores losses', () => {
    const r = rig(false);
    r.q.noteLoss();
    r.run(1, 16.7);
    expect(r.q.level).toBe(0);
    expect(r.log).toEqual([]);
  });

  it('frames are not judged for a few seconds after a recovery', () => {
    const r = rigLoss({ recoveryHoldMs: 8000 });
    r.run(5, 16.7);
    r.q.noteRecovered(r.now());
    r.run(7, 60); // the rebuild's slow frames
    expect(r.q.level).toBe(0);
    r.run(4, 60); // the hold is over: slow frames count again
    expect(r.q.level).toBeGreaterThan(0);
  });

  it('a texture burst (+100 MB between two samples) holds the governor; a gentle climb does not', () => {
    const r = rigLoss({ burstMb: 80, burstHoldMs: 6000 });
    r.run(5, 16.7);
    r.q.noteMemory(900, r.now());
    r.q.noteMemory(1000, r.now()); // +100: a burst
    r.run(5, 60);
    expect(r.q.level).toBe(0);
    r.run(4, 60);
    expect(r.q.level).toBeGreaterThan(0);
    const g = rigLoss({ burstMb: 80, burstHoldMs: 6000 });
    g.run(5, 16.7);
    g.q.noteMemory(900, g.now());
    g.q.noteMemory(950, g.now()); // +50: not one
    g.run(5, 60);
    expect(g.q.level).toBeGreaterThan(0);
  });

  it('does not step up when the memory estimate after the step would pass the budget, and does once it fits', () => {
    let mem = { totalMb: 1000, sizeBoundMb: 400 };
    const r = rigLoss({ memory: () => mem, memoryBudgetMb: 1100, memoryRetryMs: 5000 });
    r.run(80, 50); // to the bottom
    r.run(200, 16.7); // calm: climbs through every rung up to the screen's own resolution (never refused for memory, solar.io 2026-12-12), stops where MSAA 4x would grow the render size
    const stuck = r.q.level;
    expect(stuck).toBe(QUALITY_LADDER.findIndex((l) => l.name === 'full'));
    expect(r.q.snapshot().memoryBlocked).toBeGreaterThan(0);
    r.run(200, 16.7);
    expect(r.q.level).toBe(stuck);
    mem = { totalMb: 300, sizeBoundMb: 100 };
    r.run(400, 16.7);
    expect(r.q.level).toBeLessThan(stuck);
  });

  it('asks for memory only when a step up is due, not every frame', () => {
    let asked = 0;
    const r = rigLoss({ memory: () => { asked++; return { totalMb: 5000, sizeBoundMb: 1000 }; } });
    r.run(80, 50);
    r.run(100, 16.7);
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThan(40);
  });
});

describe('adaptive quality: over the memory budget (solar.io, 2026-11-08)', () => {
  const rigMem = (opts: QualityOptions = {}) => rig(true, { startGraceMs: 0, ladder: ladderFor(2), ...opts }); // a pixel ratio of 2: the page solar.io's reports are about
  /** An estimate that follows the rung: 700 MB of fixed textures plus 400 MB of render targets at scale 1 / 1 sample (scale squared, times samples). */
  const memFor = (q: () => { renderScale: number; samples: number }) => () => { const l = q(); return { totalMb: 700 + 400 * l.renderScale ** 2 * l.samples, sizeBoundMb: 400 * l.renderScale ** 2 * l.samples }; };

  it('steps down at 60 fps while the estimate is over the budget, one rung per check, and stops once it fits', () => {
    const ref: { q?: AdaptiveQuality } = {};
    const r = rigMem({ memory: memFor(() => (ref.q as AdaptiveQuality).current), memoryBudgetMb: 1100, memoryRetryMs: 5000 });
    ref.q = r.q;
    r.q.resume('supersampled 2x', 'supersampled 2x'); // scale 2: 700 + 1600 = 2300 MB
    r.run(60, 16.7);
    // 2x -> full (1100: fits) -> stays
    expect(r.q.current.name).toBe('full');
    expect(r.q.snapshot().memoryDowns).toBe(1);
    expect(memFor(() => r.q.current)().totalMb).toBeLessThanOrEqual(1100);
  });

  it('keeps stepping, spaced by the retry time, when one rung is not enough, and stops at full even if that is still over the budget (solar.io, 2026-12-12)', () => {
    const ref: { q?: AdaptiveQuality } = {};
    // the whole ladder (a pixel ratio of 1): 2x -> MSAA 4x -> full, two rungs of the same render size or more
    const r = rigMem({ ladder: ladderFor(1), memory: memFor(() => (ref.q as AdaptiveQuality).current), memoryBudgetMb: 900, memoryRetryMs: 5000 });
    ref.q = r.q;
    r.run(1, 16.7);
    r.run(3, 16.7);
    expect(r.q.snapshot().memoryDowns).toBeLessThanOrEqual(1); // not all at once
    r.run(60, 16.7);
    expect(r.q.current.name).toBe('full'); // 700 + 400 = 1100, over 900, and still no step down: the budget does not take the screen's own resolution
    expect(r.q.snapshot().memoryDowns).toBe(2);
  });

  it('does not climb back past the budget while calm, and does not walk the shadow and particle rungs for memory', () => {
    const ref: { q?: AdaptiveQuality } = {};
    const r = rigMem({ memory: memFor(() => (ref.q as AdaptiveQuality).current), memoryBudgetMb: 900, memoryRetryMs: 5000 });
    ref.q = r.q;
    r.run(300, 16.7);
    expect(r.q.current.name).toBe('full');
    expect(r.q.snapshot().memoryBlocked).toBeGreaterThan(0);
    const fixed = rigMem({ memory: () => ({ totalMb: 5000, sizeBoundMb: 0 }), memoryBudgetMb: 1100, memoryRetryMs: 5000 });
    fixed.run(120, 16.7);
    expect(fixed.q.level).toBe(0); // nothing a rung can shrink
  });

  it('is not judged inside a texture burst hold', () => {
    const r = rigMem({ memory: () => ({ totalMb: 2000, sizeBoundMb: 800 }), memoryBudgetMb: 1100 });
    r.q.noteMemory(1000, 0); r.q.noteMemory(2000, 0);
    r.q.hold(0, 6000);
    r.run(5, 16.7);
    expect(r.q.level).toBe(0);
  });
});

describe('adaptive quality: the memory budget never takes the screen\'s own resolution (solar.io, 2026-12-12, "Keep full resolution")', () => {
  /** The late game of the aeryn soak: 2,330 MB of textures and buffers no rung changes, plus 270 MB of render targets at the screen's own resolution that grow with scale squared times samples (about 1,080 MB at 2x). */
  const late = (q: () => { renderScale: number; samples: number }) => () => { const size = 270 * q().renderScale ** 2 * q().samples; return { totalMb: 2330 + size, sizeBoundMb: size }; };
  function lateGame(ladder: ReturnType<typeof ladderFor>, start: string) {
    const ref: { q?: AdaptiveQuality } = {};
    const r = rig(true, { startGraceMs: 0, ladder, memory: late(() => (ref.q as AdaptiveQuality).current), memoryBudgetMb: 1900, memoryRetryMs: 5000 });
    ref.q = r.q;
    r.q.resume(start, 'supersampled 2x');
    return r;
  }

  it('textures alone over the budget at full, fast frames: it stays on full and takes no step down for memory', () => {
    const r = lateGame(ladderFor(2), 'full');
    r.run(120, 17);
    expect(r.q.current.name).toBe('full');
    expect(r.q.snapshot().memoryDowns).toBe(0);
    expect(r.q.snapshot().steps.down).toBe(0);
    expect(r.log).toEqual([]);
  });

  it('the page ladder at a pixel ratio of 2, over the budget on supersampled 2x: it steps to full and stops there', () => {
    const r = lateGame(ladderFor(2), 'supersampled 2x');
    r.run(120, 17);
    expect(r.q.current.name).toBe('full');
    expect(r.log).toEqual(['scale 1']);
    expect(r.q.snapshot().memoryDowns).toBe(1);
    expect(r.q.snapshot().steps.down).toBe(1);
  });

  it('the full ladder, over the budget on supersampled 2x: 2x -> full + MSAA 4x -> full, and stops', () => {
    const r = lateGame(ladderFor(1), 'supersampled 2x');
    r.run(120, 17);
    expect(r.q.current.name).toBe('full');
    expect(r.log).toEqual(['scale 1', 'samples 4', 'samples 1']);
    expect(r.q.snapshot().memoryDowns).toBe(2);
    expect(r.notices).toEqual(['full + MSAA 4x', 'full']);
  });

  it('after slow frames took it to the bottom with the estimate over the budget, calm frames bring it back up to full and no further', () => {
    const r = lateGame(ladderFor(2), 'full');
    r.run(80, 50); // 20 fps: down to the bottom rung, none of it for memory
    expect(r.q.current.name).toBe('few particles');
    expect(r.q.snapshot().memoryDowns).toBe(0);
    r.run(400, 17); // calm: no shadows, 70%, 85%, full: none refused for memory; supersampled 2x would pass the budget
    expect(r.q.current.name).toBe('full');
    expect(r.q.snapshot().memoryBlocked).toBeGreaterThan(0); // it asked for 2x and was turned down
    r.run(200, 17);
    expect(r.q.current.name).toBe('full');
  });

  it('a step up to 85% and full is not refused for memory, one to supersampled 2x still is while it would pass the budget, and is taken once it fits', () => {
    let totalMb = 2600;
    const r = rig(true, { startGraceMs: 0, ladder: ladderFor(2), memoryBudgetMb: 1900, memory: () => ({ totalMb, sizeBoundMb: 270 }) });
    r.q.resume('scale 70%', 'supersampled 2x');
    r.run(120, 17);
    expect(r.q.current.name).toBe('full'); // 2600 + 270 * 3 passes 1900
    totalMb = 1000; // 1000 + 270 * 3 = 1810 fits
    r.run(60, 17);
    expect(r.q.current.name).toBe('supersampled 2x');
  });
});

describe('ladderFor', () => {
  it('has no multisampled rung at a pixel ratio of 2, and keeps it below', () => {
    expect(ladderFor(2).map((l) => l.name).slice(0, 3)).toEqual(['supersampled 2x', 'full', 'scale 85%']);
    expect(ladderFor(3).some((l) => l.samples > 1)).toBe(false);
    expect(ladderFor(1.5).map((l) => l.name)).toContain('full + MSAA 4x');
  });

  it('pins one rung of the whole ladder, even the one the pixel ratio leaves out, and ignores a name it does not know', () => {
    expect(ladderFor(2, 'full + MSAA 4x')).toEqual([{ name: 'full + MSAA 4x', renderScale: 1, samples: 4, shadows: true, particles: 1, post: { bloom: true, grain: true, ao: true, contact: true } }]);
    expect(ladderFor(2, 'nonsense').length).toBe(QUALITY_LADDER.length - 1);
  });
});

// Desktop player reports (20261110-201837, 20261103-200452): the page sat on the bottom rung ("few particles", 55% scale, no shadows) at 6-7 minutes with frames at 16.7 ms and 9-10 steps down
// against 2-3 up. Two causes: a step up that costs no memory (shadows, particles) was refused whenever the whole estimate was over the budget (most of it textures that no rung
// changes), and the wait before a step up doubled after each step that did not hold and never came back, so it sat at its 160 s ceiling for the rest of the match.
describe('adaptive quality: the render scale floor is 70% and the budget 1900 MB (solar.io, 2026-11-13)', () => {
  it('no rung renders below 70% of the screen, and the default budget lets a 1.8 GB match step up', () => {
    expect(Math.min(...QUALITY_LADDER.map((l) => l.renderScale))).toBe(0.7);
    const r = rig(true, { memory: () => ({ totalMb: 1750, sizeBoundMb: 100 }) });
    r.run(80, 50);
    r.run(400, 16.7);
    expect(r.q.level).toBe(QUALITY_LADDER.findIndex((l) => l.name === 'full')); // steps that cost 100 MB fit; MSAA 4x (+800) does not
  });
});

describe('adaptive quality: the way back up from the bottom rung at 60 fps (solar.io, 2026-11-12)', () => {
  const ladder = ladderFor(2);
  const idx = (name: string): number => ladder.findIndex((l) => l.name === name);
  /** An estimate that follows the rung, like the reports': `fixedMb` of textures and buffers, and 92 MB of render targets at 55% (the old floor; the shape is kept) that grow with the scale squared. */
  const memFor = (q: () => { renderScale: number }, fixedMb: number) => () => { const size = (92 / 0.55 ** 2) * q().renderScale ** 2; return { totalMb: fixedMb + size, sizeBoundMb: size }; };
  /** The match: frames at 60 fps with a 40 ms hitch now and then, and pairs of 300 ms stalls (a shader or texture burst arriving) at the given seconds. */
  function match(fixedMb: number, stalls: number[], opts: QualityOptions = {}) {
    const ref: { q?: AdaptiveQuality } = {};
    const r = rig(true, { ladder, memory: memFor(() => (ref.q as AdaptiveQuality).current, fixedMb), ...opts });
    ref.q = r.q;
    let t = 0, n = 0;
    const feed = (ms: number): void => { t += ms; r.q.frame(ms, t); };
    r.q.resume('supersampled 2x', 'supersampled 2x');
    const pending = [...stalls];
    while (t < 420000) {
      if (pending.length > 0 && t >= (pending[0] as number) * 1000) { pending.shift(); feed(300); feed(16.7); feed(16.7); feed(300); continue; }
      feed(++n % 400 === 0 ? 40 : 16.7);
    }
    return r.q;
  }

  it('returns to a rung with shadows on after early stalls, with the estimate over the budget on every rung (the 2026-11-10 report)', () => {
    const q = match(1170, [20, 24, 60, 64, 100, 104]);
    expect(q.snapshot().steps.down).toBeGreaterThanOrEqual(7);
    expect(ladder[q.level]?.shadows).toBe(true);
    expect(q.level).toBeLessThanOrEqual(idx('scale 70%'));
  });

  it('returns to a rung with shadows on after stalls that sent the wait to its ceiling, with the estimate under the budget (the 2026-11-03 report)', () => {
    const q = match(880, [20, 24, 30, 34, 45, 49, 60, 64, 75, 79, 90, 94, 112, 116, 138, 142, 190, 194, 250, 254]);
    expect(q.snapshot().steps.down).toBeGreaterThanOrEqual(7);
    expect(ladder[q.level]?.shadows).toBe(true);
  });

  it('a step up that held brings the wait back down, so one bad stretch does not slow every later step', () => {
    const q = match(880, [20, 24, 30, 34, 45, 49, 60, 64, 75, 79, 90, 94, 112, 116, 138, 142, 190, 194, 250, 254]);
    expect(q.snapshot().upWaitMs).toBe(20000);
  });

  it('still refuses a step that grows the render size when the estimate after it passes the budget', () => {
    const q = match(1900, []);
    expect(ladder[q.level]?.name).toBe('full'); // supersampling goes, the screen's own resolution stays (solar.io, 2026-12-12)
    expect(q.snapshot().memoryDowns).toBe(1);
    // the refusal itself: a calm match kept asking for the larger render size and was turned down each time
    expect(q.snapshot().memoryBlocked).toBeGreaterThan(0);
  });
});

describe('the post-processing stack on the rungs (render/adaptiveQuality.ts, look/postLook.ts)', () => {
  it('bloom is on down to half particles and off on the last rung; grain and AO only on the top three; contact shading goes with the shadows (the rung after 70% drops both)', () => {
    expect(QUALITY_LADDER.map((l) => `${l.name}: ${l.post.bloom ? 'b' : '-'}${l.post.grain ? 'g' : '-'}${l.post.ao ? 'a' : '-'}${l.post.contact ? 'c' : '-'}`)).toEqual([
      'supersampled 2x: bgac', 'full + MSAA 4x: bgac', 'full: bgac', 'scale 85%: b--c', 'scale 70%: b--c', 'no shadows: b---', 'half particles: b---', 'few particles: ----',
    ]);
  });

  it('only a step that changes the stack tells the actions, once, with the new rung\'s stack', () => {
    const r = rig();
    r.run(80, 50);
    expect(r.log.filter((l) => l.startsWith('post'))).toEqual(['post b--c', 'post b---', 'post ----']);
  });
});

describe('adaptive quality: telling the player (solar.io 2026-12-11, "meadow flowers vanished")', () => {
  it('each step down tells the player once, with the rung it took', () => {
    const r = rig();
    r.run(2.3, 50); // one step: 'supersampled 2x' to 'full + MSAA 4x'
    expect(r.q.level).toBe(1);
    expect(r.notices).toEqual(['full + MSAA 4x']);
    r.run(1.0, 50); // settling on the new rung: no step, no second notice
    expect(r.notices).toEqual(['full + MSAA 4x']);
    r.run(80, 50); // and down the rest of the ladder
    expect(r.notices).toEqual(['full + MSAA 4x', 'full', 'scale 85%', 'scale 70%', 'no shadows', 'half particles', 'few particles']);
    expect(r.notices.length).toBe(r.q.snapshot().steps.down);
  });

  it('a step back up says nothing', () => {
    const r = rig();
    r.run(80, 50);
    r.notices.length = 0;
    r.run(25, 16.7); // calm: one step up
    expect(r.q.snapshot().steps.up).toBe(1);
    expect(r.q.level).toBe(QUALITY_LADDER.length - 2);
    expect(r.notices).toEqual([]);
  });

  it('switching the governor off (full quality back) says nothing, and an off governor never speaks', () => {
    const r = rig();
    r.run(80, 50);
    r.notices.length = 0;
    r.q.setEnabled(false, r.now());
    expect(r.q.level).toBe(0);
    expect(r.notices).toEqual([]);
    r.run(30, 100);
    expect(r.notices).toEqual([]);
    const off = rig(false);
    off.q.noteLoss();
    off.run(30, 100);
    expect(off.notices).toEqual([]);
  });

  it('the rung taken after a context loss is a step down too', () => {
    const r = rig();
    r.run(5, 16.7);
    r.q.noteLoss();
    r.run(0.1, 16.7);
    expect(r.notices).toEqual(['full + MSAA 4x']);
  });

  it('the line names the Options switch only where the Options screen has one', () => {
    expect(qualityDownNotice(true)).toBe('Graphics lowered to keep the game smooth. You can turn off Adaptive quality in Options.');
    expect(qualityDownNotice(false)).toBe('Graphics lowered to keep the game smooth.');
  });
});

describe('adaptive quality: the climb is a trial (merge owner, 2026-12-13, "make the climb back reachable")', () => {
  const idx = (name: string): number => QUALITY_LADDER.findIndex((l) => l.name === name);
  /** A governor that went down by slow frames to the named rung, grace off; `frameMsAt(level)` is what a frame costs on each rung from then on. */
  function onRung(name: string, opts: QualityOptions = {}) {
    const r = rig(true, { startGraceMs: 0, ...opts });
    let t = 0;
    const feed = (ms: number): void => { t += ms; r.q.frame(ms, t); };
    while (r.q.current.name !== name) feed(50);
    /** `seconds` of frames whose time follows the rung in use. */
    const play = (seconds: number, frameMsAt: (level: number) => number): void => { const end = t + seconds * 1000; while (t < end) feed(frameMsAt(r.q.level)); };
    return { ...r, feed, play, at: () => t };
  }

  it('a game at a steady 20 ms a frame on scale 70% climbs back to full (the 2026-12-12 report: it sat there for good)', () => {
    const r = onRung('scale 70%');
    r.play(120, () => 20);
    expect(r.q.level).toBeLessThanOrEqual(idx('full'));
    expect(r.q.snapshot().trialsTakenBack).toBe(0);
  });

  it('a step up that costs frames is taken back, the wait doubles, and over 10 minutes it tries twice and then stops, not every 20 s (barMs Infinity)', () => {
    // 20 ms on scale 70% and 85%, 26 ms from full up: the rung above 85% costs 30%
    const r = onRung('scale 70%', { barMs: Infinity });
    const fullIdx = idx('full');
    r.play(600, (level) => level > fullIdx ? 20 : 26);
    const s = r.q.snapshot();
    expect(s.trialsTakenBack).toBe(2);
    expect(s.steps.up).toBe(3);   // 70% to 85% held; 85% to full tried twice, taken back twice, not tried a third time
    expect(s.upWaitMs).toBe(80000);
    expect(r.q.current.name).toBe('scale 85%');
  });

  it('the first take-back doubles the wait, the second doubles it again, and the player is told nothing for them', () => {
    const r = onRung('scale 85%');
    const before = r.q.snapshot().upWaitMs;
    const told = r.notices.length;
    r.play(before / 1000 + 8, (level) => level > idx('full') ? 20 : 26); // up to full, 26 ms there, back
    expect(r.q.snapshot().trialsTakenBack).toBe(1);
    expect(r.q.current.name).toBe('scale 85%');
    expect(r.q.snapshot().upWaitMs).toBe(before * 2);
    expect(r.notices.length).toBe(told); // the take-back restores what the player already had
  });

  it('a step up that costs nothing is kept: no take-back, the next rung is tried after the usual wait', () => {
    const r = onRung('scale 85%');
    r.play(30, () => 20);
    expect(r.q.current.name).toBe('full');
    expect(r.q.snapshot().trialsTakenBack).toBe(0);
    expect(r.q.snapshot().steps.down).toBeGreaterThan(0);
    const downs = r.q.snapshot().steps.down;
    r.play(60, () => 17);   // frames at the display's rate: the next rung (the multisampled one) is tried and kept
    expect(r.q.snapshot().steps.down).toBe(downs);
    expect(r.q.level).toBeLessThan(idx('full'));
  });

  it('a cost under 15% over the calm period is kept even above the display rate; a cost over it is taken back', () => {
    const kept = onRung('scale 85%');
    kept.play(30, (level) => level > idx('full') ? 20 : 22.5);   // 12.5% more: kept
    expect(kept.q.current.name).toBe('full');
    expect(kept.q.snapshot().trialsTakenBack).toBe(0);
    const back = onRung('scale 85%');
    back.play(30, (level) => level > idx('full') ? 20 : 23.5);   // 17.5% more: taken back
    expect(back.q.snapshot().trialsTakenBack).toBe(1);
  });

  it('a step up whose frames stay at the display rate is kept whatever the share (a 120 Hz screen going from 6 to 8 ms)', () => {
    const r = onRung('scale 85%');
    r.play(30, (level) => level > idx('full') ? 6 : 8);
    expect(r.q.current.name).toBe('full');
    expect(r.q.snapshot().trialsTakenBack).toBe(0);
  });

  it('frames really slow after a step up still step down for slowMs, and the wait doubles as before', () => {
    const r = onRung('scale 85%');
    const before = r.q.snapshot().upWaitMs;
    r.play(before / 1000 + 3, () => 20);   // up to full
    expect(r.q.current.name).toBe('full');
    r.play(2.2, () => 50);   // one step down (the next waits out the settle time)
    expect(r.q.level).toBeGreaterThan(idx('full'));
    expect(r.q.snapshot().upWaitMs).toBe(before * 2);
    expect(r.q.snapshot().trialsTakenBack).toBe(0);   // the slow bar took it, not the trial
  });

  it('the bar to climb is the climbMs option: frames between 25 and 33 ms do not climb', () => {
    const r = onRung('scale 70%');
    r.play(120, () => 28);
    expect(r.q.current.name).toBe('scale 70%');
    const wide = onRung('scale 70%', { climbMs: 30 });
    wide.play(60, () => 28);
    expect(wide.q.level).toBeLessThan(idx('scale 70%'));
  });

  it('an option set to a stricter share takes back a smaller cost', () => {
    const r = onRung('scale 85%', { upCost: 0.05 });
    r.play(30, (level) => level > idx('full') ? 20 : 22.5);
    expect(r.q.snapshot().trialsTakenBack).toBe(1);
  });

  describe('a rung taken back twice in a match is not tried again for a while (merge owner, 2026-12-13: 2 to 3 "Graphics lowered" lines in 10 minutes is noise)', () => {
    /** One round on a governor on `scale 70%`: calm 20 ms frames until it climbs to 85%, 10 s more so the trial is kept, then 30 ms frames (over guardMs) until the guard steps it down. */
    function round(r: ReturnType<typeof onRung>): void {
      let n = 0;
      while (r.q.level !== idx('scale 85%') && n++ < 20000) r.feed(20);
      r.play(10, () => 20);
      while (r.q.level !== idx('scale 70%') && n++ < 20000) r.feed(30);
    }

    it('after two guard step downs off 85% the third calm period does not climb, and the player was told twice (barMs Infinity: barred for the match)', () => {
      const r = onRung('scale 70%', { barMs: Infinity });
      const told = r.notices.length;
      round(r);
      round(r);
      expect(r.notices.slice(told)).toEqual(['scale 70%', 'scale 70%']);
      expect(r.q.snapshot().steps.up).toBe(2);
      expect(r.q.snapshot().rungsBarred).toBe(1);
      r.play(600, () => 20);
      expect(r.q.current.name).toBe('scale 70%');
      expect(r.q.snapshot().steps.up).toBe(2);
      expect(r.notices.length).toBe(told + 2);
    });

    it('a rung stepped down off once is still tried again', () => {
      const r = onRung('scale 70%');
      round(r);
      expect(r.q.snapshot().rungsBarred).toBe(0);
      r.play(300, () => 20);
      expect(r.q.current.name).toBe('full');
    });

    it('the refusal does not ask the memory estimate and is not counted in memoryBlocked (barMs Infinity)', () => {
      let asked = 0;
      const r = onRung('scale 70%', { barMs: Infinity, memory: () => { asked++; return { totalMb: 100, sizeBoundMb: 50 }; } });
      round(r);
      round(r);
      const before = asked;
      r.play(300, () => 20);
      expect(asked).toBe(before);
      expect(r.q.snapshot().memoryBlocked).toBe(0);
      expect(r.q.current.name).toBe('scale 70%');
    });

    it('a new match (noteLoad) tries the rung again', () => {
      const r = onRung('scale 70%');
      round(r);
      round(r);
      r.play(100, () => 20);
      expect(r.q.current.name).toBe('scale 70%');
      r.q.noteLoad(r.at());
      expect(r.q.snapshot().rungsBarred).toBe(0);
      r.play(300, () => 20);
      expect(r.q.current.name).toBe('full');
    });

    it('switching the governor off and on does not clear it', () => {
      const r = onRung('scale 70%');
      round(r);
      round(r);
      r.q.setEnabled(false, r.at());
      r.q.setEnabled(true, r.at());
      expect(r.q.snapshot().rungsBarred).toBe(1);
    });

    it('two taken-back trials of a rung bar it: 85% to full is tried twice in 10 minutes and the player is told nothing (barMs Infinity)', () => {
      const r = onRung('scale 85%', { barMs: Infinity });
      const told = r.notices.length;
      r.play(600, (level) => level > idx('full') ? 20 : 26);
      expect(r.q.snapshot().trialsTakenBack).toBe(2);
      expect(r.q.snapshot().steps.up).toBe(2);
      expect(r.q.snapshot().rungsBarred).toBe(1);
      expect(r.q.current.name).toBe('scale 85%');
      expect(r.notices.length).toBe(told);
    });

    it('a rung below the barred one is unaffected: after a fall to "no shadows" it climbs back to 70% but not to the barred 85% (barMs Infinity)', () => {
      const r = onRung('scale 70%', { barMs: Infinity });
      round(r);
      round(r);
      while (r.q.level !== idx('no shadows')) r.feed(50);
      r.play(600, () => 20);
      expect(r.q.current.name).toBe('scale 70%');
      expect(r.q.snapshot().rungsBarred).toBe(1);
    });

    it('with the default wait: no climb for 5 minutes after the second failure, then 85% and on to full, and it stays (the tester\'s case: a fall, a short battle, 25 calm minutes)', () => {
      const r = onRung('scale 70%');
      round(r);
      round(r);
      expect(r.at()).toBeLessThan(180000);   // both failures inside the first 3 minutes
      const failedAt = r.at();
      r.play(299, () => 20);
      expect(r.q.current.name).toBe('scale 70%');
      expect(r.q.snapshot().steps.up).toBe(2);
      expect(r.q.snapshot().rungsBarred).toBe(1);
      r.play(150, () => 20);   // the bar has passed (5 minutes) and the calm wait (up to 80 s after two failures) has been served
      expect(r.at()).toBeGreaterThan(failedAt + 300000);
      expect(r.q.level).toBeLessThan(idx('scale 70%'));
      expect(r.q.snapshot().rungsBarred).toBe(0);
      r.play(1500, () => 20);   // 25 more calm minutes
      expect(r.q.current.name).toBe('full');
      expect(r.q.snapshot().trialsTakenBack).toBe(0);
    });

    it('a third failure bars for 10 minutes: no climb 9 minutes after it, a climb after 10 (and a count that the wait did not reset)', () => {
      const r = onRung('scale 70%');
      round(r);
      round(r);
      r.play(400, () => 20);   // past the 5-minute bar and the calm wait: back on 85%
      expect(r.q.level).toBeLessThan(idx('scale 70%'));
      while (r.q.level !== idx('scale 70%')) r.feed(30);   // the third failure off 85%
      expect(r.q.snapshot().rungsBarred).toBe(1);
      r.play(540, () => 20);   // 9 minutes
      expect(r.q.current.name).toBe('scale 70%');
      expect(r.q.snapshot().rungsBarred).toBe(1);
      r.play(180, () => 20);   // 12 minutes: the 10-minute bar is over and the calm wait (up to 160 s) has been served
      expect(r.q.snapshot().rungsBarred).toBe(0);
      expect(r.q.level).toBeLessThan(idx('scale 70%'));
    });

    it('barMs Infinity never climbs back to the rung in a 30-minute calm stretch', () => {
      const r = onRung('scale 70%', { barMs: Infinity });
      round(r);
      round(r);
      r.play(1800, () => 20);
      expect(r.q.current.name).toBe('scale 70%');
      expect(r.q.snapshot().steps.up).toBe(2);
      expect(r.q.snapshot().rungsBarred).toBe(1);
    });

    it('barMs sets the first wait: a 60-second bar lets the rung back in two minutes', () => {
      const r = onRung('scale 70%', { barMs: 60000 });
      round(r);
      round(r);
      r.play(59, () => 20);
      expect(r.q.current.name).toBe('scale 70%');
      r.play(120, () => 20);
      expect(r.q.level).toBeLessThan(idx('scale 70%'));
    });
  });
});

describe('adaptive quality: the climb stops at the screen\'s resolution, a trial is never kept above climbMs, a climbed-back rung has a tighter slow bar (merge owner, 2026-12-13)', () => {
  /** A governor on `ladder` (the first rung when it has none of the names asked for) taken down by 50 ms frames to `name`; `play` feeds frames whose time follows `frameMsAt(level)`. */
  function onRung(name: string, ladder: readonly QualityLevel[] = QUALITY_LADDER, opts: QualityOptions = {}) {
    const r = rig(true, { startGraceMs: 0, ladder, ...opts });
    let t = 0;
    const feed = (ms: number): void => { t += ms; r.q.frame(ms, t); };
    while (r.q.current.name !== name) feed(50);
    const play = (seconds: number, frameMsAt: (level: number) => number): void => { const end = t + seconds * 1000; while (t < end) feed(frameMsAt(r.q.level)); };
    return { ...r, feed, play };
  }
  const three = QUALITY_LADDER.filter((l) => ['full', 'scale 85%', 'scale 70%'].includes(l.name));

  it('flat 20 ms frames climb scale 70% to 85% to full and stop there, on the full ladder and on the one at a pixel ratio of 2', () => {
    for (const ladder of [QUALITY_LADDER, ladderFor(2)]) {
      const r = onRung('scale 70%', ladder);
      r.log.length = 0;
      r.play(600, () => 20);
      expect(r.q.current.name).toBe('full');
      expect(r.q.snapshot().steps.up).toBe(2);
      expect(r.q.snapshot().trialsTakenBack).toBe(0);
      expect(r.log.filter((l) => l.startsWith('samples'))).toEqual([]);   // never into the multisampled rung
      expect(r.log.filter((l) => l.startsWith('scale'))).toEqual(['scale 0.85', 'scale 1']);   // and never to 2x
    }
  });

  it('frames of 17 ms still climb all the way to the top rung, on both ladders', () => {
    for (const ladder of [QUALITY_LADDER, ladderFor(2)]) {
      const r = onRung('scale 70%', ladder);
      r.play(900, () => 17);
      expect(r.q.current.name).toBe('supersampled 2x');
      expect(r.q.snapshot().trialsTakenBack).toBe(0);
    }
  });

  it('rungs each 14% dearer, from 20 ms on scale 70%: the step to 85% (22.8 ms) is kept, the step to full (26 ms) is taken back', () => {
    const r = onRung('scale 70%');
    const bottom = QUALITY_LADDER.findIndex((l) => l.name === 'scale 70%');
    r.play(70, (level) => 20 * 1.14 ** (bottom - level));
    expect(r.q.current.name).toBe('scale 85%');
    expect(r.q.snapshot().trialsTakenBack).toBe(1);
    expect(r.q.snapshot().steps.up).toBe(2);
  });

  it('a rung climbed back to steps down for 30 ms frames (guardMs 29): the player is told, it is not a take-back', () => {
    const r = onRung('scale 70%', three);
    r.play(150, () => 14);
    expect(r.q.current.name).toBe('full');
    const told = r.notices.length;
    const downs = r.q.snapshot().steps.down;
    r.play(2.5, () => 30);
    expect(r.q.current.name).toBe('scale 85%');
    expect(r.notices.length).toBe(told + 1);
    expect(r.notices[told]).toBe('scale 85%');
    expect(r.q.snapshot().steps.down).toBe(downs + 1);
    expect(r.q.snapshot().trialsTakenBack).toBe(0);
    r.play(30, () => 30);   // 85% is still better than the deepest rung: another step, onto the deepest, where 30 ms is under the slow bar
    expect(r.q.current.name).toBe('scale 70%');
    expect(r.notices.length).toBe(told + 2);
  });

  it('the same 30 ms frames do not step down a fresh governor at its starting rung, nor one on the deepest rung it has been on', () => {
    const fresh = rig(true, { startGraceMs: 0, ladder: three });
    fresh.run(120, 30);
    expect(fresh.q.current.name).toBe('full');
    expect(fresh.notices).toEqual([]);
    const deep = onRung('scale 70%', three);
    const told = deep.notices.length;
    deep.play(120, () => 30);
    expect(deep.q.current.name).toBe('scale 70%');
    expect(deep.notices.length).toBe(told);
  });

  it('a guard step down within the calm time of the step up doubles the wait like any step down', () => {
    const r = onRung('scale 70%', three);
    const before = r.q.snapshot().upWaitMs;
    r.play(before / 1000 + 8, () => 14);   // up to 85%, trial kept
    expect(r.q.current.name).toBe('scale 85%');
    r.play(2.5, () => 30);
    expect(r.q.current.name).toBe('scale 70%');
    expect(r.q.snapshot().upWaitMs).toBe(before * 2);
    expect(r.q.snapshot().trialsTakenBack).toBe(0);
  });
});

describe('adaptive quality: a game loaded in a page that already ran one gets the start grace again', () => {
  /** A page that has been running for 60 s at 17 ms (the first game's time), grace on. */
  function page() {
    const r = rig(true, { startGraceMs: 8000 });
    let t = 0;
    const feed = (ms: number): void => { t += ms; r.q.frame(ms, t); };
    while (t < 60000) feed(17);
    return { ...r, feed, at: () => t };
  }
  /** The loading of a second game: two stalls of 300 ms within 4 s, then 60 ms frames until `seconds` after the load began. */
  const loadingHitches = (p: ReturnType<typeof page>, from: number, seconds: number): void => {
    p.feed(300); p.feed(17); p.feed(300);
    while (p.at() < from + seconds * 1000) p.feed(60);
  };

  it('without the call, the second game\'s loading hitches step down (the case the call exists for)', () => {
    const p = page();
    loadingHitches(p, p.at(), 3);
    expect(p.q.level).toBeGreaterThan(0);
  });

  it('with the call, hitches in the first 8 s do not step down, and slow frames after that do', () => {
    const p = page();
    const from = p.at();
    p.q.noteLoad(from);
    loadingHitches(p, from, 7.5);
    expect(p.q.level).toBe(0);
    expect(p.q.snapshot().steps).toEqual({ down: 0, up: 0 });
    while (p.at() < from + 8200) p.feed(17);
    for (let i = 0; i < 100; i++) p.feed(60);   // slow for real, after the grace
    expect(p.q.level).toBeGreaterThan(0);
  });

  it('does not reset the rung, the floor or the back-off', () => {
    const p = page();
    p.q.noteLoss();
    p.feed(17);   // the loss takes its rung with the next frame
    for (let i = 0; i < 300; i++) p.feed(60);
    const before = { level: p.q.level, snap: p.q.snapshot(), carry: p.q.carry() };
    expect(before.level).toBeGreaterThan(1);
    p.q.noteLoad(p.at());
    const after = p.q.snapshot();
    expect(after.level).toBe(before.snap.level);
    expect(after.floor).toBe(before.snap.floor);
    expect(after.upWaitMs).toBe(before.snap.upWaitMs);
    expect(after.steps).toEqual(before.snap.steps);
    expect(p.q.carry()).toEqual(before.carry);
  });
});
