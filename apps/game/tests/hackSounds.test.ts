// A hack through the real path (2026-10-27): sim events -> cuesFor -> the player's catalogue lookup, budget and announcer queue -> a source per sound, in the 2050 pack's own events.
// The AudioContext is a fake that records what plays; the audio log (`player.log`, the QA surface `window.__game.app.audio.log`) names each cue and the file it played.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioEventsV0 } from '@threat-command/packs';
import type { SimEvent } from '@threat-command/sim';
import type { CueContext } from '@threat-command/client/audio/cues';
import { cuesFor, modePickCue, rankUpCue } from '@threat-command/client/audio/cues';
import { catalogFromAudio } from '@threat-command/client/audio/realCatalog';
import { AudioPlayer, NO_STAND_IN } from '../src/audio/player';

const PACK = fileURLToPath(new URL('../../../content/packs/u2050-audio/', import.meta.url));
const packDoc = (skin: boolean): AudioEventsV0 => {
  const d = JSON.parse(readFileSync(`${PACK}audio/events.json`, 'utf8')) as AudioEventsV0;
  if (!skin) delete (d as { skin?: unknown }).skin;
  return d;
};

function fakeContext(): { Ctx: new () => unknown; started: { n: number } } {
  const started = { n: 0 };
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  class Ctx {
    state = 'suspended'; // as in the VM browser: resolution is what is checked
    sampleRate = 8000;
    destination = {};
    currentTime = 0;
    createGain(): unknown { return { gain: param(), connect: (n: unknown) => n, disconnect() {} }; }
    createStereoPanner(): unknown { return { pan: param(), connect: (n: unknown) => n, disconnect() {} }; }
    createBuffer(_c: number, length: number) { return { length, duration: length / 8000, copyToChannel() {} }; }
    createBufferSource(): unknown {
      const s = { buffer: null, onended: null, connect: (n: unknown) => n, disconnect() {}, start: () => { started.n++; }, stop() {} };
      return s;
    }
    decodeAudioData() { return Promise.resolve({ duration: 1, length: 8000 }); }
    resume() { return Promise.resolve(); }
  }
  return { Ctx: Ctx as never, started };
}

function player(side: string, standIns: boolean, skin = true): { p: AudioPlayer; started: { n: number }; read: string[] } {
  const f = fakeContext();
  vi.stubGlobal('AudioContext', f.Ctx);
  const p = new AudioPlayer();
  p.unlock();
  p.catalog = catalogFromAudio(packDoc(skin), side, { fileRoot: 'pack:u2050-audio/' });
  const read: string[] = [];
  p.readFile = async (path: string) => { read.push(path); return new Uint8Array(4); };
  p.standIns = standIns;
  return { p, started: f.started, read };
}

const ctx = (viewer: number): CueContext => ({ viewer, ownerOf: () => undefined, kindsOf: () => undefined, templateOf: () => undefined, posOf: () => undefined, relation: () => 'enemies' });
const hack = (target: number, by: number, category: string): SimEvent => ({ type: 'hackIncoming', tick: 1, target, by, category, durationTicks: 300 });
const ended = (target: number, by: number, category: string): SimEvent => ({ type: 'hackEnded', tick: 1, target, by, category } as unknown as SimEvent);
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const played = (p: AudioPlayer): string[] => p.log.filter((l) => !l.startsWith('music'));

describe('a hack through the player', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('the target plays the warning sting and its side\'s line for the category, both resolved to pack files', async () => {
    const { p } = player('Kiln', false);
    await p.play(cuesFor([hack(1, 2, 'defences')], ctx(1)), 1000);
    await flush();
    const log = played(p);
    expect(log.map((l) => l.split(' ')[0])).toEqual(['hack.incoming', 'eva.hackIncoming']);
    expect(log[0]).toMatch(/^hack\.incoming pack:u2050-audio\/audio\/sfx\/HackIncoming_[123]\.ogg$/);
    expect(log[1]).toBe('eva.hackIncoming pack:u2050-audio/audio/voice/EvaKiln_HackedDefences_1.ogg');
  });

  it('the hacker plays the launch sound and "launched"; a bystander plays nothing', async () => {
    const { p } = player('Fray', false);
    await p.play(cuesFor([hack(1, 2, 'cash')], ctx(2)), 1000);
    await flush();
    const log = played(p);
    expect(log[0]).toMatch(/^hack\.launch pack:u2050-audio\/audio\/sfx\/HackLaunch_[123]\.ogg$/);
    expect(log[1]).toBe('eva.hackLaunched pack:u2050-audio/audio/voice/EvaFray_HackLaunched_1.ogg');
    const bystander = player('Fray', true);
    await bystander.p.play(cuesFor([hack(1, 2, 'cash'), ended(1, 2, 'cash')], ctx(3)), 1000);
    await flush();
    expect(played(bystander.p)).toEqual([]);
    expect(bystander.started.n).toBe(0);
  });

  it('hackEnded (the sim\'s event, by shape) restores the target with a chime and the line', async () => {
    const { p } = player('Argent', false);
    await p.play(cuesFor([ended(1, 2, 'radar')], ctx(1)), 1000);
    await flush();
    const log = played(p);
    expect(log[0]).toMatch(/^hack\.restored pack:u2050-audio\/audio\/sfx\/HackRestored_[123]\.ogg$/);
    expect(log[1]).toBe('eva.systemsRestored pack:u2050-audio/audio/voice/EvaArgent_SystemsRestored_1.ogg');
  });

  it('a Firewall upgrade plays the shield sting and the side\'s FirewallOnline line (not the generic upgrade line)', async () => {
    const { p } = player('Argent', false);
    const up: SimEvent = { type: 'upgradeCompleted', tick: 1, player: 1, target: null, upgrade: 'u2050.Upgrade_MeshFirewallI' };
    await p.play(cuesFor([up], ctx(1)), 1000);
    await flush();
    expect(played(p)).toHaveLength(2);
    expect(played(p).find((l) => l.startsWith('eva.upgradeComplete'))).toBe('eva.upgradeComplete pack:u2050-audio/audio/voice/EvaArgent_FirewallOnline_1.ogg');
    expect(played(p).find((l) => l.startsWith('hack.firewall'))).toMatch(/Firewall_[123]\.ogg$/);
  });

  it('Null Directive has its announcer\'s line beside the sting, and no stand-in tone is added even with stand-ins on', async () => {
    const { p, started } = player('NullDirective', true);
    await p.play(cuesFor([hack(1, 2, 'power')], ctx(1)), 1000);
    await flush();
    expect(played(p).map((l) => l.split(' ')[0])).toEqual(['hack.incoming', 'eva.hackIncoming']);
    expect(played(p)[1]).toBe('eva.hackIncoming pack:u2050-audio/audio/voice/EvaNullDirective_HackedPower_1.ogg');
    expect(started.n).toBe(2);
  });

  it('launching a hack plays HackLaunch alone: its power.initiate gets no stand-in tone beside it (stand-ins ON); another power with no event keeps its stand-in', async () => {
    const fired = (power: string): SimEvent => ({ type: 'specialPowerFired', tick: 1, player: 2, power, source: 7 } as unknown as SimEvent);
    const { p } = player('Fray', true);
    await p.play(cuesFor([fired('u2050.Power_WireHack'), hack(1, 2, 'cash')], ctx(2)), 1000);
    await flush();
    expect(played(p).map((l) => l.split(' ')[0])).toEqual(['hack.launch', 'eva.hackLaunched']);
    for (const power of ['u2050.Power_Hack', 'u2050.Power_MeshHack', 'u2050.Power_StreetHack']) {
      const other = player('Fray', true);
      await other.p.play(cuesFor([fired(power)], ctx(2)), 1000);
      await flush();
      expect(played(other.p), power).toEqual([]);
    }
    const plain = player('Fray', true);
    await plain.p.play(cuesFor([fired('u2050.Power_SneakAttack')], ctx(2)), 1000);
    await flush();
    expect(played(plain.p)).toEqual(['power.initiate stand-in']);
  });

  it('the local player\'s own mode pick plays its mode\'s sound', async () => {
    const { p } = player('Argent', false);
    await p.play([modePickCue('aggressive')], 1000);
    await flush();
    expect(played(p)[0]).toMatch(/^ui\.modePick pack:u2050-audio\/audio\/sfx\/ModePickAggressive_[123]\.ogg$/);
  });

  it('a rank-up plays the promotion sound from the 2050 pack (generals P1)', async () => {
    const { p } = player('Kiln', false);
    await p.play([rankUpCue()], 1000);
    await flush();
    expect(played(p)[0]).toMatch(/^ui\.rankUp pack:u2050-audio\/audio\/sfx\/UiRankUp_[123]\.ogg$/);
  });

  it('a catalogue without the skin marker plays none of it, and no stand-in either (the Zero Hour game is untouched)', async () => {
    const { p, started } = player('Argent', true, false);
    await p.play([...cuesFor([hack(1, 2, 'power'), ended(1, 2, 'power')], ctx(1)), modePickCue('defensive'),
      ...cuesFor([{ type: 'upgradeCompleted', tick: 1, player: 1, target: null, upgrade: 'u2050.Upgrade_FirewallI' }], ctx(1)).filter((c) => c.name === 'hack.firewall')], 1000);
    await flush();
    expect(played(p)).toEqual([]);
    expect(started.n).toBe(0);
  });

  it('the cues with no stand-in are exactly the new ones', () => {
    // + the rank-up pick sound (generals P1, 2026-12-12): pack-only, no stand-in
    // + the step-3 cues (2026-11-11): a weapon's detonation and the two munition stings have no synthesised stand-in; the 2050 pack voices them
    expect([...NO_STAND_IN].sort()).toEqual(['blackout.incoming', 'blackout.launch', 'blackout.restored', 'detonation', 'eva.blackoutIncoming', 'eva.blackoutLaunched', 'eva.blackoutRestored', 'eva.brownoutRecovered', 'eva.brownoutTier2', 'eva.brownoutTier3', 'eva.hackIncoming', 'eva.hackLaunched', 'eva.systemsRestored', 'hack.firewall', 'hack.incoming', 'hack.launch', 'hack.restored', 'munition.jammed', 'munition.shotDown', 'power.land', 'ui.modePick', 'ui.rankUp']);
  });
});
