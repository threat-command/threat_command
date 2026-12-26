// The structures' idle hums in the player: a looping source per audible hum, keyed by the object, re-elected and re-panned as the camera moves, in a pool of their own.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioEventsV0 } from '@threat-command/packs';
import type { AudioCue } from '@threat-command/client/audio/cues';
import { catalogFromAudio } from '@threat-command/client/audio/realCatalog';
import { AudioPlayer, LOOP_FADE_OUT_S, LOOP_UPDATE_MS } from '../src/audio/player';

const ev = (id: string, o: Record<string, unknown> = {}) =>
  ({ id, kind: 'sound', files: [`audio/sfx/${id}_1.ogg`], volume: 35, limit: 1, priority: 'lowest', control: ['loop'], type: ['world', 'shrouded', 'everyone'], minRange: 40, maxRange: 350, ...o });
const doc = (events: ReturnType<typeof ev>[]): AudioEventsV0 => ({ schema: 'gen.audio/0', events, eva: [], misc: [], skin: {} }) as unknown as AudioEventsV0;

interface Param { value: number; sets: number[]; targets: number[] }
interface Node { param: Param; out: Node | null }
interface Src { loop: boolean; starts: number; offsets: number[]; stopped: boolean; disconnected: boolean; stopAt: number | null; gain: Param | null; pan: Param | null; playbackRate: Param; onended: (() => void) | null }

function fake(): { Ctx: new () => unknown; sources: Src[]; masters: Param[]; time: { now: number } } {
  const sources: Src[] = [];
  const masters: Param[] = [];
  const time = { now: 0 };
  const param = (): Param => ({ value: 1, sets: [], targets: [] });
  class Ctx {
    state = 'suspended'; // as in the VM browser: the bookkeeping must work without a running clock
    sampleRate = 8000;
    destination = {};
    get currentTime(): number { return time.now; }
    createGain(): unknown {
      const g = param();
      if (masters.length === 0) masters.push(g);
      return {
        gain: Object.assign(g, {
          setValueAtTime: (v: number) => { g.value = v; g.sets.push(v); },
          linearRampToValueAtTime: (v: number) => { g.sets.push(v); },
          setTargetAtTime: (v: number) => { g.targets.push(v); },
          cancelScheduledValues: () => undefined,
        }),
        connect: (n: unknown) => n, disconnect: () => undefined,
      };
    }
    createStereoPanner(): unknown { return { pan: param(), connect: (n: unknown) => n, disconnect: () => undefined }; }
    createBuffer(_c: number, length: number) { return { length, duration: length / 8000, copyToChannel() {} }; }
    createBufferSource(): unknown {
      const s: Src & Record<string, unknown> = {
        loop: false, starts: 0, offsets: [], stopped: false, disconnected: false, stopAt: null, gain: null, pan: null, onended: null, buffer: null,
        playbackRate: Object.assign(param(), { setTargetAtTime: (v: number) => s.playbackRate.targets.push(v) }),
        connect(n: { gain?: Param; pan?: Param }) { if (n.gain !== undefined && s.gain === null) s.gain = n.gain; return { connect: (p: { pan?: Param }) => { if (p.pan !== undefined) s.pan = p.pan; return { connect: () => undefined }; } }; },
        disconnect: () => { s.disconnected = true; },
        start: (_w: number, off: number) => { s.starts++; s.offsets.push(off); },
        stop: (at: number) => { s.stopped = true; s.stopAt = at; },
      };
      sources.push(s);
      return s;
    }
    decodeAudioData() { return Promise.resolve({ duration: 6, length: 48000 }); }
    resume() { return Promise.resolve(); }
  }
  return { Ctx: Ctx as never, sources, masters, time };
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

function player(events: ReturnType<typeof ev>[], standIns = false): { p: AudioPlayer; sources: Src[]; masters: Param[]; time: { now: number } } {
  const f = fake();
  vi.stubGlobal('AudioContext', f.Ctx);
  const p = new AudioPlayer();
  p.unlock();
  p.catalog = catalogFromAudio(doc(events), 'NullDirective');
  p.readFile = async () => new Uint8Array(4);
  p.standIns = standIns;
  return { p, ...f };
}

const start = (object: number, template: string, x: number, y = 0, state?: 'damaged'): AudioCue => ({ name: 'loop.start', object, variant: template, at: { x, y }, structure: true, priority: 0, ...(state === undefined ? {} : { state }) });
const stop = (object: number, template: string): AudioCue => ({ name: 'loop.stop', object, variant: template, priority: 0 });
const live = (s: Src[]): Src[] => s.filter((x) => x.starts > 0 && !x.stopped);
let clock = 1000;
/** Advance the player's clock past the update interval and give the async decode a turn. */
const tick = async (p: AudioPlayer): Promise<void> => { clock += LOOP_UPDATE_MS + 10; await p.pump(clock); await flush(); };

describe('the structure hums in the player', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('a loop.start makes one looping source, from the pack\'s Ambient event, panned and at the event\'s level', async () => {
    const { p, sources } = player([ev('ReactorAmbient')]);
    p.listener = { x: 0, y: 0 };
    await p.play([start(7, 'u2050.Reactor', -35)], clock);
    await flush();
    await tick(p);
    expect(live(sources)).toHaveLength(1);
    const s = live(sources)[0] as Src;
    expect(s.loop).toBe(true);
    expect(s.gain?.sets.at(-1)).toBeCloseTo(0.35 * p.volumes.sound, 5); // full distance gain (35 is inside minRange 40) times the event's volume times the sound volume
    expect(s.pan?.value).toBeCloseTo(-35 / 700, 5);
    expect(p.loopReport()).toMatchObject([{ object: 7, event: 'ReactorAmbient', audible: true, playing: true }]);
  });

  it('a stop and a start with the damaged state swaps the object\'s hum for the damaged event\'s, and back; with no damaged event the plain hum plays', async () => {
    const { p, sources } = player([ev('ReactorAmbient'), ev('ReactorAmbientDamaged'), ev('CoreAmbient')]);
    const events = (): (string | null)[] => p.loopReport().map((r) => r.event);
    await p.play([start(1, 'u2050.Reactor', 10), start(2, 'u2050.Core', 20)], clock);
    await tick(p);
    expect(events()).toEqual(['ReactorAmbient', 'CoreAmbient']);
    const first = sources[0] as Src;
    await p.play([stop(1, 'u2050.Reactor'), start(1, 'u2050.Reactor', 10, 0, 'damaged')], clock);
    await tick(p);
    expect(first.stopped).toBe(true); // the plain hum fades out ...
    expect(events().sort()).toEqual(['CoreAmbient', 'ReactorAmbientDamaged']); // ... and the damaged one is the object's hum
    expect(live(sources)).toHaveLength(2);
    await p.play([stop(1, 'u2050.Reactor'), start(1, 'u2050.Reactor', 10)], clock); // repaired
    await tick(p);
    expect(events().sort()).toEqual(['CoreAmbient', 'ReactorAmbient']);
    await p.play([stop(2, 'u2050.Core'), start(2, 'u2050.Core', 20, 0, 'damaged')], clock); // no CoreAmbientDamaged: the plain hum
    await tick(p);
    expect(events().sort()).toEqual(['CoreAmbient', 'ReactorAmbient']);
  });

  it('a loop.stop stops that object\'s source with a short fade and leaves the others alone', async () => {
    const { p, sources, time } = player([ev('ReactorAmbient'), ev('CoreAmbient')]);
    await p.play([start(1, 'u2050.Reactor', 10), start(2, 'u2050.Core', 20)], clock);
    await tick(p);
    expect(live(sources)).toHaveLength(2);
    const reactor = sources[0] as Src;
    time.now = 5;
    await p.play([stop(1, 'u2050.Reactor')], clock);
    expect(reactor.stopped).toBe(true);
    expect(reactor.stopAt).toBeGreaterThan(5 + LOOP_FADE_OUT_S - 1e-9);
    expect(reactor.stopAt).toBeLessThan(5 + LOOP_FADE_OUT_S + 0.05);
    expect(live(sources)).toHaveLength(1);
    expect(p.loopReport().map((r) => r.object)).toEqual([2]);
    await p.play([stop(1, 'u2050.Reactor')], clock); // a second stop is nothing
    expect(live(sources)).toHaveLength(1);
  });

  it('five Reactors in range make one voice, the nearest, and the camera re-elects', async () => {
    const { p, sources } = player([ev('ReactorAmbient')]);
    p.listener = { x: 0, y: 0 };
    await p.play([100, 150, 200, 250, 300].map((x, i) => start(i + 1, 'u2050.Reactor', x)), clock);
    await tick(p);
    expect(p.loopReport().filter((r) => r.playing).map((r) => r.object)).toEqual([1]);
    expect(live(sources)).toHaveLength(1);
    p.listener = { x: 320, y: 0 };
    await tick(p);
    expect(p.loopReport().filter((r) => r.playing).map((r) => r.object)).toEqual([5]);
    expect(live(sources)).toHaveLength(1); // the first faded out, the fifth started
  });

  it('a hum out of range is paused (its source released) and resumes where it would have been when the camera comes back', async () => {
    const { p, sources, time } = player([ev('ReactorAmbient')]);
    p.listener = { x: 0, y: 0 };
    await p.play([start(1, 'u2050.Reactor', 100)], clock);
    await tick(p);
    expect(live(sources)).toHaveLength(1);
    p.listener = { x: 1000, y: 0 };
    await tick(p);
    expect(live(sources)).toHaveLength(0);
    expect(p.loopReport()).toMatchObject([{ audible: false, gain: 0, playing: false }]);
    time.now = 8.5; // the clock ran on while it was away: a six-second loop is 2.5 s in
    p.listener = { x: 0, y: 0 };
    await tick(p);
    expect(live(sources)).toHaveLength(1);
    expect(sources.length).toBe(2);
    expect((sources[1] as Src).offsets[0]).toBeCloseTo(2.5, 5);
  });

  it('as the camera moves, a live hum\'s gain and pan are recomputed', async () => {
    const { p, sources } = player([ev('ReactorAmbient')]);
    p.listener = { x: 0, y: 0 };
    await p.play([start(1, 'u2050.Reactor', 100)], clock);
    await tick(p);
    const s = live(sources)[0] as Src;
    p.listener = { x: -105, y: 0 }; // 205 away: 1 - (205 - 40) / 310 of the way
    await tick(p);
    expect(s.gain?.targets.at(-1)).toBeCloseTo((1 - 165 / 310) * 0.35 * p.volumes.sound, 5);
    expect(s.pan?.value).toBeCloseTo(205 / 700, 5);
  });

  it('only six hums sound at once, and a base full of them takes no channel from the world pool', async () => {
    const events = Array.from({ length: 9 }, (_, i) => ev(`T${i}Ambient`));
    const weapons = Array.from({ length: 25 }, (_, i) => ev(`W${i}Weapon`, { control: [], limit: 3, priority: 'normal', maxRange: 5000, minRange: 0 }));
    const { p, sources } = player([...events, ...weapons]);
    p.listener = { x: 0, y: 0 };
    await p.play(Array.from({ length: 9 }, (_, i) => start(i + 1, `u2050.T${i}`, 50 + i * 10)), clock);
    await tick(p);
    expect(live(sources)).toHaveLength(6);
    expect(p.loopReport().filter((r) => r.playing)).toHaveLength(6);
    // the world pool still has all twenty-five of its channels
    await p.play(Array.from({ length: 25 }, (_, i) => ({ name: 'fire', variant: `w.W${i}`, by: `W${i}`, at: { x: 10, y: 0 }, priority: 1 })), clock + 1);
    await flush();
    expect(p.report().live).toBe(25);
    expect(live(sources).filter((s) => !s.loop)).toHaveLength(25);
  });

  it('keeps six ambient voices and four movement voices even while a forty-unit group trades places', async () => {
    const { p, sources } = player([ev('StaticAmbient'), ev('ReactorAmbient'), ...['A', 'B', 'C', 'D', 'E'].map((s) => ev(`Move${s}`, { limit: 2 }))]);
    const units = Array.from({ length: 40 }, (_, i): AudioCue => ({
      name: 'loop.start', object: i + 1, variant: `Move${'ABCDE'[i % 5]}`, at: { x: 50 + i * 6, y: 0 }, movement: true, rate: 0.9, priority: 0,
    }));
    await p.play([start(1, 'u2050.Static', 20), start(42, 'u2050.Reactor', 20), ...units], clock);
    await tick(p);
    const playing = () => p.loopReport().filter((r) => r.playing);
    expect(p.loopReport()).toHaveLength(42);
    expect(playing().filter((r) => r.movement).map((r) => r.object)).toEqual([1, 2, 3, 4]);
    expect(playing()).toHaveLength(6);
    const moving = live(sources).filter((s) => s.playbackRate.value === 0.9);
    expect(moving).toHaveLength(4);
    await p.play([{ ...units[0]!, name: 'loop.move', rate: 1.2 }], clock + 1);
    expect(moving.filter((s) => s.playbackRate.targets.includes(1.2))).toHaveLength(1);
    p.listener = { x: 260, y: 0 };
    await tick(p);
    const connected = sources.filter((s) => s.starts > 0 && !s.disconnected);
    expect(connected).toHaveLength(6);
    expect(connected.filter((s) => s.playbackRate.value === 0.9)).toHaveLength(4);
    p.stopMovementLoops();
    expect(p.loopReport().map((r) => r.event)).toEqual(['StaticAmbient', 'ReactorAmbient']);
    p.setScreen('loading');
    expect(p.loopReport()).toEqual([]);
  });

  it('pans and attenuates movement with camera rotation and zoom, and releases it in fog', async () => {
    const { p, sources } = player([ev('MoveTracked')]);
    await p.play([{ name: 'loop.start', object: 1, variant: 'MoveTracked', at: { x: 100, y: 50 }, movement: true, priority: 0 }], clock);
    await tick(p);
    expect(p.loopReport()).toMatchObject([{ gain: 0.768, pan: 0.143, playing: true }]);
    p.loopZoom = 400;
    p.loopYaw = Math.PI / 2;
    await tick(p);
    expect(p.loopReport()).toMatchObject([{ gain: 0.384, pan: -0.036, playing: true }]);
    p.visibility = () => 1;
    await tick(p);
    expect(p.loopReport()).toMatchObject([{ gain: 0, playing: false }]);
    expect(live(sources)).toHaveLength(0);
    p.visibility = () => 0;
    p.listener = { x: 900, y: 50 };
    await tick(p);
    expect(p.loopReport()).toMatchObject([{ distance: 800, playing: false }]);
  });

  it('a template with no Ambient event makes no loop and no stand-in, even with stand-ins on (a stand-in must never loop)', async () => {
    const { p, sources } = player([ev('ReactorAmbient')], true);
    await p.play([start(3, 'u2050.Depot', 10)], clock);
    await tick(p);
    expect(sources).toHaveLength(0);
    expect(p.loopReport()).toEqual([]);
  });

  it('a hum registered before the first gesture (a match that starts on a locked context) starts when the context is unlocked', async () => {
    const f = fake();
    vi.stubGlobal('AudioContext', f.Ctx);
    const p = new AudioPlayer();
    p.catalog = catalogFromAudio(doc([ev('CoreAmbient')]), 'NullDirective');
    p.readFile = async () => new Uint8Array(4);
    await p.play([start(1, 'u2050.Core', 10)], clock);
    expect(p.loopReport()).toMatchObject([{ object: 1, playing: false }]);
    p.unlock(); // alone: nothing here calls updateLoops again
    await flush();
    expect(live(f.sources)).toHaveLength(1);
  });

  it('leaving the game screen stops every hum and ignores new ones until the game screen is entered again', async () => {
    const { p, sources } = player([ev('ReactorAmbient'), ev('CoreAmbient')]);
    await p.play([start(1, 'u2050.Reactor', 10), start(2, 'u2050.Core', 20)], clock);
    await tick(p);
    expect(live(sources)).toHaveLength(2);
    p.setScreen('score');
    expect(live(sources)).toHaveLength(0);
    expect(p.loopReport()).toEqual([]);
    await p.play([start(3, 'u2050.Reactor', 10)], clock);
    await tick(p);
    expect(p.loopReport()).toEqual([]); // not in a match
    p.setScreen('game');
    await p.play([start(3, 'u2050.Reactor', 10)], clock);
    await tick(p);
    expect(live(sources)).toHaveLength(1);
  });

  it('mute and the sound volume reach the hums (the master gain mutes; the sound volume scales the level at the next update)', async () => {
    const { p, sources, masters } = player([ev('ReactorAmbient')]);
    await p.play([start(1, 'u2050.Reactor', 10)], clock);
    await tick(p);
    const s = live(sources)[0] as Src;
    p.setMuted(true);
    expect(masters[0]?.value).toBe(0);
    p.setMuted(false);
    p.setVolume('sound', 0.5);
    await tick(p);
    expect(s.gain?.targets.at(-1)).toBeCloseTo(0.35 * 0.5, 5);
  });

  it('between updates a frame does no work for the hums (four updates a second, not one per frame)', async () => {
    const { p, sources } = player([ev('ReactorAmbient')]);
    p.listener = { x: 0, y: 0 };
    await p.play([start(1, 'u2050.Reactor', 10)], clock);
    await tick(p);
    const s = live(sources)[0] as Src;
    const before = s.gain?.targets.length ?? 0;
    const at = clock;
    for (let i = 1; i <= 10; i++) await p.pump(at + i * 10); // ten frames inside one interval
    expect(s.gain?.targets.length).toBe(before);
    await p.pump(at + LOOP_UPDATE_MS + 1);
    expect(s.gain?.targets.length).toBe(before + 1);
  });

  it('fifty hums cost little to keep up (measured; the bound only catches a per-frame blow-up)', async () => {
    const events = [ev('CoreAmbient'), ev('ReactorAmbient'), ev('FabricatorAmbient')];
    const { p } = player(events);
    p.listener = { x: 0, y: 0 };
    const names = ['Core', 'Reactor', 'Fabricator'];
    await p.play(Array.from({ length: 50 }, (_, i) => start(i + 1, `u2050.${names[i % 3]}`, (i % 10) * 30)), clock);
    await tick(p);
    const t0 = performance.now();
    for (let i = 0; i < 200; i++) { clock += LOOP_UPDATE_MS + 1; p.listener = { x: i, y: 0 }; p.updateLoops(clock); }
    const per = (performance.now() - t0) / 200;
    expect(per).toBeLessThan(2); // measured 0.047 ms a pass on the dev machine, 2026-10-27, with the Web Audio nodes faked
  });
});
