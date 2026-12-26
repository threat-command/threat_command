// A one-shot sound must never reach `AudioParam.value` with a non-finite number (the browser throws "The provided float value is non-finite" and the sound is lost), and a cue raised
// before the game's catalogue is attached must not sound a stand-in beep that the pack's own sound replaces a moment later.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioEventsV0 } from '@threat-command/packs';
import { catalogFromAudio } from '@threat-command/client/audio/realCatalog';
import { AudioPlayer } from '../src/audio/player';

const ev = (id: string): Record<string, unknown> =>
  ({ id, kind: 'sound', files: [`audio/${id}_1.ogg`], volume: 100, limit: 3, priority: 'normal', control: [], type: ['world', 'everyone'], minRange: 0, maxRange: 5000 });
const doc = (events: Record<string, unknown>[]): AudioEventsV0 => ({ format: 'gen.audio/0', events, eva: [], misc: [], skin: {} }) as unknown as AudioEventsV0;

/** A param that refuses a non-finite value, as the browser's does. */
function param(initial: number, written: number[]): { value: number } {
  let v = initial;
  return { get value() { return v; }, set value(n: number) { if (!Number.isFinite(n)) throw new TypeError('The provided float value is non-finite.'); v = n; written.push(n); } };
}

function fakeContext(): { Ctx: new () => unknown; started: () => number; gains: number[]; pans: number[] } {
  const gains: number[] = [];
  const pans: number[] = [];
  let started = 0;
  const node = () => ({ connect: (n: unknown) => n });
  class Ctx {
    state = 'running';
    sampleRate = 8000;
    destination = {};
    createGain() { return { ...node(), gain: param(1, gains) }; }
    createStereoPanner() { return { ...node(), pan: param(0, pans) }; }
    createBuffer(_c: number, length: number) { return { length, duration: length / 8000, copyToChannel() {} }; }
    createBufferSource() { return { ...node(), buffer: null, onended: null, start: () => { started++; }, stop: () => {} }; }
    decodeAudioData() { return Promise.resolve({ duration: 0.4, length: 3200 }); }
    resume() { return Promise.resolve(); }
  }
  return { Ctx: Ctx as never, started: () => started, gains, pans };
}

function player(events: Record<string, unknown>[] = [ev('LumenWeapon')]) {
  const f = fakeContext();
  vi.stubGlobal('AudioContext', f.Ctx);
  const p = new AudioPlayer();
  p.unlock();
  f.gains.length = 0; // the master gain set while unlocking is not a sound's
  p.catalog = catalogFromAudio(doc(events), 'Argent');
  p.readFile = async () => new Uint8Array(4);
  return { p, f };
}

const fire = (at?: { x: number; y: number }) => ({ name: 'fire', variant: 'w.Lumen', by: 'Lumen', ...(at ? { at } : {}), priority: 1 });

describe('a one-shot sound always gets a finite gain', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a cue whose position is NaN plays as a non-positional sound (full gain, centred), not as a lost sound', async () => {
    const { p, f } = player();
    p.listener = { x: 100, y: 100 };
    await p.play([fire({ x: Number.NaN, y: 5 })], 1000);
    expect(f.started()).toBe(1);
    expect(f.gains).toEqual([0.8]); // distance gain 1 x event volume 1 x the default sound volume 0.8
    expect(f.pans).toEqual([0]);
  });

  it('an infinite position is an unknown position too', async () => {
    const { p, f } = player();
    await p.play([fire({ x: 10, y: Number.POSITIVE_INFINITY })], 1000);
    expect(f.started()).toBe(1);
    expect(f.gains).toEqual([0.8]);
  });

  it('a real position still attenuates (the guard does not flatten positional sounds)', async () => {
    const { p, f } = player();
    p.listener = { x: 0, y: 0 };
    await p.play([fire({ x: 2500, y: 0 })], 1000); // full gain to 300 (the default minimum), silent at 5000: 0.5319 x volume 0.8
    expect(f.gains[0]).toBeCloseTo(0.42553, 4);
  });

  it('a volume set to NaN is ignored: the next sound still plays at the volume it had', async () => {
    const { p, f } = player();
    p.setVolume('sound', Number.NaN);
    expect(p.volumes.sound).toBe(0.8);
    await p.play([fire()], 1000);
    expect(f.gains).toEqual([0.8]);
  });
});

describe('a cue raised before the catalogue is attached', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is dropped while the catalogue is pending, not sounded as a stand-in', async () => {
    const { p, f } = player();
    p.catalog = null;
    p.catalogPending = true;
    await p.play([fire({ x: 0, y: 0 })], 1000);
    expect(f.started()).toBe(0);
    expect(p.reasons['loading']).toBe(1);
  });

  it('plays the pack sound, with no stand-in, once the catalogue is attached', async () => {
    const { p, f } = player();
    p.catalog = null;
    p.catalogPending = true;
    await p.play([fire()], 1000);
    p.catalog = catalogFromAudio(doc([ev('LumenWeapon')]), 'Argent');
    p.catalogPending = false;
    await p.play([fire()], 2000);
    expect(f.started()).toBe(1);
    expect(p.log.at(-1)).toBe('fire audio/LumenWeapon_1.ogg');
  });

  it('with no catalogue and nothing pending (a cue the game has no sound for) the stand-in still plays', async () => {
    const { p, f } = player();
    p.catalog = null;
    await p.play([fire()], 1000);
    expect(f.started()).toBe(1);
    expect(p.log.at(-1)).toBe('fire stand-in');
  });
});
