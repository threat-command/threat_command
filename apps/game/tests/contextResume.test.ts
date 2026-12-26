// The part of the cascade handling that outlives a page reload (save/contextResume.ts): the marker, the cap on reloads, and the resume. The cascade trigger itself is in
// graphicsRecovery.test.ts; the real reload is the browser run in docs/client/context-loss.md.
import { describe, expect, it, vi } from 'vitest';
import { MARKER_MAX_AGE_MS, MAX_RELOADS, RELOAD_WINDOW_MS, recordReload, reloadAllowed, resumeAfterReload, takeMarker } from '../src/save/contextResume';
import type { ResumeStore } from '../src/save/contextResume';

const memory = (): ResumeStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: (k) => { data.delete(k); } };
};
const marker = (at: number) => ({ id: '2050-recovery', game: '2050', tick: 9000, at });

describe('the marker a reloading page leaves', () => {
  it('is taken once: the page that resumed does not resume again on its next reload', () => {
    const s = memory();
    expect(recordReload(s, marker(1000))).toBe(true);
    expect(takeMarker(s, '2050', 2000)).toEqual(marker(1000));
    expect(takeMarker(s, '2050', 2000)).toBeNull();
  });

  it("is ignored when it is another game's or stale, and still removed", () => {
    const s = memory();
    recordReload(s, marker(1000));
    expect(takeMarker(s, 'zh', 2000)).toBeNull();
    recordReload(s, marker(1000));
    expect(takeMarker(s, '2050', 1000 + MARKER_MAX_AGE_MS + 1)).toBeNull();
    expect(takeMarker(s, '2050', 2000)).toBeNull();
  });

  it('a store that refuses writes reports false, so the page does not reload into a game nothing brings back', () => {
    const s: ResumeStore = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => undefined };
    expect(recordReload(s, marker(1000))).toBe(false);
  });
});

describe('the cap on reloads (a reload that keeps losing the context must not loop)', () => {
  it('allows two in ten minutes and refuses the third, then allows again once the first has aged out', () => {
    const s = memory();
    expect(MAX_RELOADS).toBe(2);
    expect(reloadAllowed(s, 0)).toBe(true);
    recordReload(s, marker(0));
    expect(reloadAllowed(s, 60_000)).toBe(true);
    recordReload(s, marker(60_000));
    expect(reloadAllowed(s, 120_000)).toBe(false);
    expect(reloadAllowed(s, RELOAD_WINDOW_MS + 1)).toBe(true);
  });
});

describe('the resume after the reload', () => {
  const host = (ok: boolean) => ({ content: { id: '2050' }, saves: { load: vi.fn(async () => ok) }, say: vi.fn() });

  it('loads the saved game and tells the player what happened and where the clock is', async () => {
    const s = memory();
    recordReload(s, marker(1000));
    const h = host(true);
    expect(await resumeAfterReload(h, s, 2000)).toBe(true);
    expect(h.saves.load).toHaveBeenCalledWith('2050-recovery');
    expect(h.say).toHaveBeenCalledTimes(1);
    expect(h.say.mock.calls[0]?.[0]).toContain('You are back at 5:00.'); // tick 9000 at 30 ticks a second
  });

  it('does nothing without a marker', async () => {
    const h = host(true);
    expect(await resumeAfterReload(h, memory(), 2000)).toBe(false);
    expect(h.saves.load).not.toHaveBeenCalled();
  });

  it('says where the save is when it cannot be loaded', async () => {
    const s = memory();
    recordReload(s, marker(1000));
    const h = host(false);
    expect(await resumeAfterReload(h, s, 2000)).toBe(false);
    expect(h.say.mock.calls[0]?.[0]).toContain('Graphics recovery');
  });
});
