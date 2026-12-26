import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioPlayer } from '../src/audio/player';
import { skinAudioUrl } from '../src/audio/skinAudioPack';

function setup() {
  const gain = () => ({ value: 1, setTargetAtTime: vi.fn() });
  class Context {
    currentTime = 4;
    destination = {};
    state = 'running';
    createGain = vi.fn(() => ({ context: this, connect: vi.fn(), disconnect: vi.fn(), gain: gain() }));
    createBufferSource = vi.fn(() => ({ loop: false, connect: vi.fn(), disconnect: vi.fn(), playbackRate: gain(), start: vi.fn(), stop: vi.fn() }));
    async decodeAudioData() { return { duration: 6 }; }
  }
  const ctx = new Context();
  vi.stubGlobal('AudioContext', function () { return ctx; });
  const player = new AudioPlayer();
  const read = vi.fn(async (_path: string) => new Uint8Array(4));
  player.readFile = read;
  return { player, ctx, read };
}

describe('2050 map ambience', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('bundles both credited library samples', async () => {
    expect(await skinAudioUrl('audio/ambience/loop_ambient_01.ogg')).toBeTruthy();
    expect(await skinAudioUrl('audio/ambience/ambient.ogg')).toBeTruthy();
  });

  it('waits for a 2050 game and unlock, uses one sound voice outside both budgets, and releases it on exit', async () => {
    const { player, ctx, read } = setup();
    player.setAtmosphere('golden');
    player.unlock();
    player.setAtmosphere('golden'); // Zero Hour
    expect(read).not.toHaveBeenCalled();
    player.screenMusic = true;
    player.volumes.sound = 0.5;
    for (let i = 0; i < 40; i++) player.setAtmosphere('golden');
    await vi.waitFor(() => expect(ctx.createBufferSource).toHaveBeenCalledTimes(1));
    expect(read).toHaveBeenCalledExactlyOnceWith('pack:u2050-audio/audio/ambience/ambient.ogg');
    const source = ctx.createBufferSource.mock.results[0]!.value;
    expect(source.start).toHaveBeenCalledOnce();
    expect(source.loop).toBe(true);
    expect(ctx.createGain.mock.results[1]!.value.gain.setTargetAtTime).toHaveBeenCalledWith(0.09, 4, 0.4);
    expect(player.report().live).toBe(0);
    expect(player.loopReport()).toEqual([]);
    player.setScreen('menu');
    player.setAtmosphere('haze');
    expect(source.stop).toHaveBeenCalledOnce();
    expect(source.disconnect).toHaveBeenCalledOnce();
    expect(ctx.createBufferSource).toHaveBeenCalledTimes(1);
  });

  it('drops a decode overtaken by a map change, and stays silent after pause or mute', async () => {
    const { player, ctx, read } = setup();
    player.unlock();
    player.screenMusic = true;
    player.setAtmosphere('golden');
    player.setAtmosphere('haze');
    await vi.waitFor(() => expect(ctx.createBufferSource).toHaveBeenCalledTimes(1));
    expect(read).toHaveBeenLastCalledWith('pack:u2050-audio/audio/ambience/loop_ambient_01.ogg');
    const source = ctx.createBufferSource.mock.results[0]!.value;
    expect(source.playbackRate.value).toBe(0.75);
    player.setAtmosphere(null);
    player.setMuted(true);
    player.setAtmosphere('clear');
    await Promise.resolve();
    expect(source.stop).toHaveBeenCalledOnce();
    expect(ctx.createBufferSource).toHaveBeenCalledTimes(1);
  });
});
