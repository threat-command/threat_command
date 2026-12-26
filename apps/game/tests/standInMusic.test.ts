// The generated stand-in music: a valid, quiet, loopable WAV per screen, and the UI blips are distinct.
import { describe, expect, it } from 'vitest';
import { STAND_IN_MUSIC_SECONDS, standInMusicWav } from '../src/audio/standInMusic';
import { standIn } from '../src/audio/player';

describe('standInMusicWav', () => {
  const wav = standInMusicWav('menu', 8000);
  const dv = new DataView(wav.buffer);

  it('is a 16-bit mono PCM WAV of the loop length', () => {
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(dv.getUint16(22, true)).toBe(1);
    expect(dv.getUint16(34, true)).toBe(16);
    expect(dv.getUint32(40, true)).toBe(8000 * STAND_IN_MUSIC_SECONDS * 2);
  });

  it('is quiet, not silent, and joins its own start (a loop without a click)', () => {
    let peak = 0;
    for (let i = 44; i < wav.length; i += 2) peak = Math.max(peak, Math.abs(dv.getInt16(i, true)));
    expect(peak).toBeGreaterThan(2000);
    expect(peak).toBeLessThan(18000);
    const first = dv.getInt16(44, true);
    const last = dv.getInt16(wav.length - 2, true);
    expect(Math.abs(first - last)).toBeLessThan(3000);
  });

  it('each screen has its own pad, and the same screen the same bytes', () => {
    expect(standInMusicWav('game', 8000)).not.toEqual(wav);
    expect(standInMusicWav('menu', 8000)).toEqual(wav);
  });
});

describe('the UI stand-in blips', () => {
  it('are short, audible and different from each other', () => {
    const names = ['ui.click', 'ui.queueAdd', 'ui.queueCancel', 'ui.placeOk', 'ui.placeInvalid', 'eva.insufficientFunds'];
    const bufs = names.map((n) => standIn(n, 8000));
    for (const b of bufs) {
      expect(b.length).toBeLessThan(8000 * 0.6);
      expect(Math.max(...b.map(Math.abs))).toBeGreaterThan(0.05);
    }
    for (let i = 0; i < bufs.length; i++) for (let j = i + 1; j < bufs.length; j++) expect([...(bufs[i] as Float32Array)]).not.toEqual([...(bufs[j] as Float32Array)]);
  });
});
