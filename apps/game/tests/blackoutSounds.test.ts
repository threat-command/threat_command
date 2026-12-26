// The Null Directive's Blackout through the real path (WP8b, 2026-11-03): sim `blackoutStarted` / `blackoutEnded` -> cuesFor -> the player's catalogue lookup and announcer queue -> the
// pack's own stings and `Eva<Side>_Blackout*` takes, for each of the four sides. The AudioContext is a fake that records what plays; `player.log` is the QA surface.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AudioEventsV0 } from '@threat-command/packs';
import type { SimEvent } from '@threat-command/sim';
import type { CueContext } from '@threat-command/client/audio/cues';
import { cuesFor } from '@threat-command/client/audio/cues';
import { catalogFromAudio } from '@threat-command/client/audio/realCatalog';
import { AudioPlayer } from '../src/audio/player';

const PACK = fileURLToPath(new URL('../../../content/packs/u2050-audio/', import.meta.url));
const packDoc = (skin: boolean): AudioEventsV0 => {
  const d = JSON.parse(readFileSync(`${PACK}audio/events.json`, 'utf8')) as AudioEventsV0;
  if (!skin) delete (d as { skin?: unknown }).skin;
  return d;
};

function player(side: string, standIns: boolean, skin = true): AudioPlayer {
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  class Ctx {
    state = 'suspended'; sampleRate = 8000; destination = {}; currentTime = 0;
    createGain(): unknown { return { gain: param(), connect: (n: unknown) => n, disconnect() {} }; }
    createStereoPanner(): unknown { return { pan: param(), connect: (n: unknown) => n, disconnect() {} }; }
    createBuffer(_c: number, length: number) { return { length, duration: length / 8000, copyToChannel() {} }; }
    createBufferSource(): unknown {
      // a take that ends at once, so the announcer is free for the next line (it says one at a time)
      const s: { onended: (() => void) | null; [k: string]: unknown } = { buffer: null, onended: null, connect: (n: unknown) => n, disconnect() {}, stop() {}, start: () => { setTimeout(() => s.onended?.(), 0); } };
      return s;
    }
    decodeAudioData() { return Promise.resolve({ duration: 1, length: 8000 }); }
    resume() { return Promise.resolve(); }
  }
  vi.stubGlobal('AudioContext', Ctx);
  const p = new AudioPlayer();
  p.unlock();
  p.catalog = catalogFromAudio(packDoc(skin), side, { fileRoot: 'pack:u2050-audio/' });
  p.readFile = async () => new Uint8Array(4);
  p.standIns = standIns;
  return p;
}

const ctx = (viewer: number): CueContext => ({ viewer, ownerOf: () => undefined, kindsOf: () => undefined, templateOf: () => undefined, posOf: () => undefined, relation: (a, b) => (a === b ? 'allies' : 'enemies') });
const started = (by: number, victims: number[]): SimEvent => ({ type: 'blackoutStarted', tick: 7, by, victims, durationTicks: 150 });
const ended = (target: number, by: number): SimEvent => ({ type: 'blackoutEnded', tick: 157, target, by });
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
// a sting has three takes and the player picks one at random: the take number is not what is under test
const played = (p: AudioPlayer): string[] => p.log.filter((l) => !l.startsWith('music')).map((l) => l.replace(/_\d\.ogg$/, '_N.ogg'));
const SFX = 'pack:u2050-audio/audio/sfx/';
const VOICE = 'pack:u2050-audio/audio/voice/';
const SIDES = ['Argent', 'Kiln', 'Fray', 'NullDirective'];

describe('the Blackout through the audio player, for every side', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(SIDES)('%s: a victim hears the warning sting and its own announcer line, then the grid coming back', async (side) => {
    const p = player(side, false);
    await p.play(cuesFor([started(1, [2])], ctx(2)), 1000);
    await flush();
    await p.play(cuesFor([ended(2, 1)], ctx(2)), 7000);
    await flush();
    expect(played(p)).toEqual([
      `blackout.incoming ${SFX}BlackoutIncoming_N.ogg`,
      `eva.blackoutIncoming ${VOICE}Eva${side}_BlackoutIncoming_N.ogg`,
      `blackout.restored ${SFX}BlackoutRestored_N.ogg`,
      `eva.blackoutRestored ${VOICE}Eva${side}_BlackoutRestored_N.ogg`,
    ]);
  });

  it.each(SIDES)('%s: the launcher hears the discharge and "launched", and a bystander nothing', async (side) => {
    const p = player(side, true);
    await p.play(cuesFor([started(1, [2])], ctx(1)), 1000);
    await flush();
    expect(played(p)).toEqual([`blackout.launch ${SFX}BlackoutLaunch_N.ogg`, `eva.blackoutLaunched ${VOICE}Eva${side}_BlackoutLaunched_N.ogg`]);
    const q = player(side, true);
    await q.play(cuesFor([started(1, [2])], ctx(3)), 1000);
    await q.play(cuesFor([ended(2, 1)], ctx(3)), 7000);
    await flush();
    expect(played(q)).toEqual([]);
  });

  it('the warning line is refused a second time inside 3 s and accepted after', async () => {
    const p = player('Argent', false);
    await p.play(cuesFor([started(1, [2])], ctx(2)), 1000);
    await flush();
    await p.play(cuesFor([started(1, [2])], ctx(2)), 2500);
    await flush();
    expect(played(p).filter((l) => l.startsWith('eva.blackoutIncoming'))).toHaveLength(1);
    await p.play(cuesFor([started(1, [2])], ctx(2)), 4100);
    await flush();
    expect(played(p).filter((l) => l.startsWith('eva.blackoutIncoming'))).toHaveLength(2);
  });

  it('a catalogue without the skin marker (the Zero Hour game) plays none of it', async () => {
    const p = player('Argent', true, false);
    await p.play(cuesFor([started(1, [2])], ctx(2)), 1000);
    await p.play(cuesFor([started(1, [2])], ctx(1)), 1100);
    await p.play(cuesFor([ended(2, 1)], ctx(2)), 7000);
    await flush();
    expect(played(p)).toEqual([]);
  });
});

describe('the pack holds the Blackout and the new units', () => {
  it('has the three stings with three takes and the 12 announcer lines, and every file exists', () => {
    const doc = packDoc(true);
    const byId = new Map(doc.events.map((e) => [e.id, e]));
    for (const id of ['BlackoutIncoming', 'BlackoutLaunch', 'BlackoutRestored']) {
      const e = byId.get(id)!;
      expect(e.files, id).toEqual([1, 2, 3].map((i) => `audio/sfx/${id}_${i}.ogg`));
      expect([e.limit, e.minRange, e.maxRange], id).toEqual([1, 0, 0]);
    }
    for (const side of SIDES)
      for (const l of ['Incoming', 'Launched', 'Restored']) expect(byId.get(`Eva${side}_Blackout${l}`)?.files, `${side} ${l}`).toEqual([`audio/voice/Eva${side}_Blackout${l}_1.ogg`]);
    for (const e of doc.events.filter((x) => /Blackout/.test(x.id) || /^(Spindle|Phalanx|Auger|Mandate)/.test(x.id)))
      for (const f of e.files) expect(readFileSync(`${PACK}${f}`).subarray(0, 4).toString('latin1'), f).toBe('OggS');
  });

  it('the Blackout structure is a machine structure with its own select and hit', () => {
    const cat = catalogFromAudio(packDoc(true), 'NullDirective', { fileRoot: 'pack:u2050-audio/' });
    expect(cat.find('ack.select', 'u2050.Blackout', undefined, true)?.files).toEqual([`${SFX}BlackoutSelect_1.ogg`, `${SFX}BlackoutSelect_2.ogg`]);
    expect(cat.find('hit', 'u2050.Blackout', 'structure')?.id).toBe('BlackoutHit');
  });
});
