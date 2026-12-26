// The Zero Hour game plays Zero Hour's own sounds and nothing else (solar.io, 2026-10-22: "zero hour should always remain with zero hour sounds"): no 2050 pack
// layered over the install, and no synthesised stand-in for a cue the install has no event for.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioEventsV0 } from '@threat-command/packs';
import { audioCatalogFor } from '../src/audio/skinAudioPack';
import { AudioPlayer } from '../src/audio/player';

const ev = (id: string, file: string) => ({ id, files: [file], volume: 100, limit: 2 });
const doc = (events: ReturnType<typeof ev>[], skin?: AudioEventsV0['skin']): AudioEventsV0 =>
  ({ format: 'gen.audio/0', events, eva: [], misc: [], ...(skin === undefined ? {} : { skin }) }) as unknown as AudioEventsV0;

const install = doc([ev('CrusaderTankWeapon', 'audio/sounds/vcruweaa.wav')]);
const pack2050 = doc([ev('SabreWeapon', 'audio/sfx/SabreWeapon_1.ogg')], {} as never);

describe('the sound lookup of each game', () => {
  it('the Zero Hour game reads the install alone: a Crusader fires its own sound, not the 2050 Sabre', () => {
    const cat = audioCatalogFor(install, null, 'America')!;
    expect(cat.find('fire', 'zh.CrusaderTankGun', 'zh.AmericaTankCrusader')?.files).toEqual(['audio/sounds/vcruweaa.wav']);
  });

  it('the 2050 game reads its pack alone, files under pack:u2050-audio/, and its units by their own names (the pack maps no Zero Hour object)', () => {
    const cat = audioCatalogFor(install, pack2050, 'Argent')!;
    expect(cat.find('fire', 'u2050.Weapon_Coilgun', 'u2050.Sabre')?.files).toEqual(['pack:u2050-audio/audio/sfx/SabreWeapon_1.ogg']);
    expect(cat.find('fire', 'zh.CrusaderTankGun', 'zh.AmericaTankCrusader')).toBeNull(); // neither the pack's Sabre nor the install's Crusader
  });
});

describe('the in-match music player', () => {
  it('is the 2050 game\'s alone: the Zero Hour game\'s player has none (its music is the look milestone\'s director)', () => {
    expect(new AudioPlayer().musicPlayer).toBeNull();
  });
});

/** The parts of an AudioContext the player touches; counts the sources it starts. */
function fakeContext() {
  const started: unknown[] = [];
  const node = () => ({ connect: (n: unknown) => n, gain: { value: 1 }, pan: { value: 0 } });
  class Ctx {
    state = 'running';
    sampleRate = 8000;
    destination = {};
    createGain() { return node(); }
    createStereoPanner() { return node(); }
    createBuffer(_c: number, length: number) { return { length, copyToChannel() {} }; }
    createBufferSource() { const s = { ...node(), buffer: null, onended: null, start: () => started.push(s) }; return s; }
    decodeAudioData() { return Promise.reject(new Error('no codec')); }
    resume() { return Promise.resolve(); }
  }
  return { Ctx, started };
}

describe('a cue the catalogue has no sound for', () => {
  afterEach(() => vi.unstubAllGlobals());

  for (const [standIns, plays] of [[true, 1], [false, 0]] as const) {
    it(`${standIns ? 'plays the stand-in in the 2050 game' : 'is silent in the Zero Hour game'}`, async () => {
      const { Ctx, started } = fakeContext();
      vi.stubGlobal('AudioContext', Ctx);
      const p = new AudioPlayer();
      p.unlock();
      p.catalog = audioCatalogFor(install, null, 'America');
      p.readFile = async () => new Uint8Array(4);
      p.standIns = standIns;
      await p.play([{ name: 'fire', variant: 'zh.SomeWeaponWithNoSound', by: 'zh.ChinaTankOverlord', priority: 1 }], 0);
      expect(started).toHaveLength(plays);
      expect(p.log.filter((l) => l.includes('stand-in'))).toHaveLength(plays);
    });
  }
});
