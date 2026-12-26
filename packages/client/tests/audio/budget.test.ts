// The sound budget (EA's SoundManager::canPlayNow): per-event limits, priority stealing, distance and shroud culling, channel counts.
import { describe, expect, it } from 'vitest';
import { CHANNELS, FxSoundLog, SoundBudget, distanceGain } from '../../src/audio/budget';
import type { SoundRequest } from '../../src/audio/budget';

const L = { x: 0, y: 0 };
const world = (key: string, o: Partial<SoundRequest> = {}): SoundRequest => ({ key, pool: 'world', priority: 2, limit: 0, at: { x: 10, y: 0 }, ...o });

describe('SoundBudget', () => {
  it('a limit counts the instances of one EVENT: a second weapon is not starved by the first (the old limit was per cue class)', () => {
    const b = new SoundBudget();
    const out: boolean[] = [];
    for (let i = 0; i < 5; i++) out.push(b.admit(world('RamWeapon', { limit: 2 }), 0, L).ok);
    for (let i = 0; i < 5; i++) out.push(b.admit(world('SabreWeapon', { limit: 2 }), 0, L).ok);
    expect(out).toEqual([true, true, false, false, false, true, true, false, false, false]);
    expect(b.countOf('RamWeapon')).toBe(2);
    expect(b.countOf('SabreWeapon')).toBe(2);
  });

  it('refuses with the reason: limit', () => {
    const b = new SoundBudget();
    b.admit(world('A', { limit: 1 }), 0, L);
    expect(b.admit(world('A', { limit: 1 }), 0, L)).toEqual({ ok: false, reason: 'limit' });
  });

  it('an interrupt event at its limit replaces its oldest instance', () => {
    const b = new SoundBudget();
    const first = b.admit(world('A', { limit: 1, interrupt: true }), 0, L);
    const second = b.admit(world('A', { limit: 1, interrupt: true }), 1, L);
    expect(second.ok && second.kill).toEqual([first.ok ? first.handle : -1]);
    expect(b.countOf('A')).toBe(1);
  });

  it('a voice frees its channel when released, or when its time has passed', () => {
    const b = new SoundBudget();
    const a = b.admit(world('A', { limit: 1 }), 0, L);
    expect(b.admit(world('A', { limit: 1 }), 100, L).ok).toBe(false);
    if (a.ok) b.setDuration(a.handle, 0, 300);
    expect(b.admit(world('A', { limit: 1 }), 299, L).ok).toBe(false);
    expect(b.admit(world('A', { limit: 1 }), 300, L).ok).toBe(true);
  });

  it('a full pool: the lowest-priority sound below the newcomer gives up its channel, an equal or louder one does not', () => {
    const b = new SoundBudget();
    const handles: number[] = [];
    for (let i = 0; i < CHANNELS.world; i++) {
      const r = b.admit(world(`e${i}`, { priority: i === 7 ? 1 : 2 }), 0, L);
      if (r.ok) handles.push(r.handle);
    }
    expect(b.count('world')).toBe(25);
    expect(b.admit(world('same', { priority: 1 }), 0, L)).toEqual({ ok: false, reason: 'channels' }); // no lower sound than 1 is playing
    const steal = b.admit(world('boss', { priority: 2 }), 0, L);
    expect(steal.ok && steal.kill).toEqual([handles[7]]); // the one sound of priority 1
    expect(b.count('world')).toBe(25);
    expect(b.admit(world('boss2', { priority: 2 }), 0, L).ok).toBe(false); // everything left is priority 2 or the newcomer is no higher
  });

  it('the pools are separate: a full world pool does not stop a UI sound or the announcer', () => {
    const b = new SoundBudget();
    for (let i = 0; i < CHANNELS.world; i++) b.admit(world(`e${i}`), 0, L);
    expect(b.admit({ key: 'UiClick', pool: 'ui', priority: 2, limit: 0 }, 0, L).ok).toBe(true);
    expect(b.admit({ key: 'Eva', pool: 'speech', priority: 2, limit: 0 }, 0, L).ok).toBe(true);
  });

  it('distance: beyond MaxRange is culled, nearer is quieter, a critical or global sound is heard from anywhere', () => {
    const b = new SoundBudget();
    expect(b.admit(world('A', { at: { x: 800, y: 0 }, maxRange: 800 }), 0, L)).toEqual({ ok: false, reason: 'distance' });
    const near = b.admit(world('A', { at: { x: 450, y: 0 }, minRange: 100, maxRange: 800 }), 0, L);
    expect(near.ok && near.gain).toBeCloseTo(0.5, 9);
    expect(b.admit(world('C', { at: { x: 9e5, y: 0 }, maxRange: 800, priority: 4 }), 0, L).ok).toBe(true);
    expect(b.admit(world('G', { at: { x: 9e5, y: 0 }, maxRange: 800, global: true }), 0, L).ok).toBe(true);
    expect(b.admit({ key: 'ui', pool: 'ui', priority: 2, limit: 0 }, 0, L).ok).toBe(true); // no place, no distance
  });

  it('a sound too quiet at the listener (MinSampleVolume 2%) is not worth a channel', () => {
    const b = new SoundBudget();
    expect(b.admit(world('A', { at: { x: 799, y: 0 }, minRange: 0, maxRange: 800 }), 0, L)).toEqual({ ok: false, reason: 'quiet' });
  });

  it('shrouded events are not played over ground that is not clear; other events are', () => {
    const b = new SoundBudget();
    const fogged = (): number => 1;
    expect(b.admit(world('A', { shrouded: true }), 0, L, fogged)).toEqual({ ok: false, reason: 'shroud' });
    expect(b.admit(world('A', { shrouded: true }), 0, L, () => 0).ok).toBe(true);
    expect(b.admit(world('B', { shrouded: false }), 0, L, fogged).ok).toBe(true);
    expect(b.admit(world('C', { shrouded: true }), 0, L, null).ok).toBe(true); // no shroud, an omniscient viewer
  });
});

describe('distanceGain', () => {
  it('is 1 inside the minimum, 0 at the maximum, linear between', () => {
    expect(distanceGain(50, 100, 500)).toBe(1);
    expect(distanceGain(300, 100, 500)).toBeCloseTo(0.5, 9);
    expect(distanceGain(500, 100, 500)).toBe(0);
  });
});

describe('FxSoundLog', () => {
  it('knows whether an FX sound sounded near a place within a window', () => {
    const f = new FxSoundLog();
    f.note({ x: 100, y: 100 }, 1000);
    expect(f.covered({ x: 120, y: 100 }, 900, 1200)).toBe(true);
    expect(f.covered({ x: 400, y: 100 }, 900, 1200)).toBe(false); // elsewhere
    expect(f.covered({ x: 120, y: 100 }, 1100, 1200)).toBe(false); // earlier than the window
    expect(f.covered(undefined, 0, 9e9)).toBe(false);
  });
});
