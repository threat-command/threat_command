// A saved music slider holds from the first track after a reload: the channel used to start at full until a slider was moved.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioPlayer } from '../src/audio/player';

const elements: FakeAudio[] = [];
class FakeAudio {
  volume = 1;
  paused = true;
  src = '';
  currentTime = 0;
  duration = 100;
  constructor() { elements.push(this); }
  addEventListener(): void {}
  play(): Promise<void> { this.paused = false; return Promise.resolve(); }
  pause(): void { this.paused = true; }
}

/** A player as a reloaded page builds it, playing its first track. */
async function firstTrack(saved: number | null, screenMusic: boolean): Promise<number> {
  const raw = saved === null ? null : JSON.stringify({ music: saved, sound: 0.8, voice: 0.7, musicCurve: 2 });
  vi.stubGlobal('localStorage', { getItem: () => raw, setItem: () => undefined });
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:track', revokeObjectURL: () => undefined });
  elements.length = 0;
  const p = new AudioPlayer();
  p.screenMusic = screenMusic;
  p.music.trackSource = () => Promise.resolve(new Uint8Array([1]));
  p.music.play('track');
  await vi.waitFor(() => expect(elements.length).toBe(1));
  return (elements[0] as FakeAudio).volume;
}
afterEach(() => vi.unstubAllGlobals());

describe('the saved music volume after a reload', () => {
  it('2050: a slider saved at 20 plays at 20 on the 2050 curve (0.7 x 0.13 x 0.2^2)', async () => {
    expect(await firstTrack(0.2, true)).toBeCloseTo(0.00364, 6);
  });
  it('2050: a fresh profile plays at the default 55, not at full', async () => {
    expect(await firstTrack(null, true)).toBeCloseTo(0.0275275, 6);
  });
  it('Zero Hour: a slider saved at 20 plays at 0.7 x 0.2', async () => {
    expect(await firstTrack(0.2, false)).toBeCloseTo(0.14, 6);
  });
});
