// solar.io 2026-12-09: the 2050 music was still loud, so the curve's ceiling dropped (0.63 -> 0.13) and a profile saved under the old curve starts its music slider at the default again.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioPlayer } from '../src/audio/player';

const store = (init: Record<string, string> = {}): Storage => {
  const m = new Map<string, string>(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
};
afterEach(() => vi.unstubAllGlobals());

describe('the music slider after the quieter 2050 curve', () => {
  it('a profile saved under the old curve (solar.io at 25%) starts the music at the default again, keeping sound and voice', () => {
    vi.stubGlobal('localStorage', store({ 'gen.audio.volumes': JSON.stringify({ music: 0.25, sound: 0.6, voice: 0.4 }) }));
    const p = new AudioPlayer();
    expect(p.volumes).toEqual({ music: 0.55, sound: 0.6, voice: 0.4 });
  });

  it('a slider set under the new curve is kept, and saving marks the profile with the new curve', () => {
    const s = store();
    vi.stubGlobal('localStorage', s);
    new AudioPlayer().setVolume('music', 0.3);
    expect(JSON.parse(s.getItem('gen.audio.volumes') as string)).toMatchObject({ music: 0.3, musicCurve: 2 });
    expect(new AudioPlayer().volumes.music).toBe(0.3);
  });
});
