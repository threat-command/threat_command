// Null Directive's brown-out tier lines through the real path (2026-11-02): sim `brownoutTierChanged` -> cuesFor -> the player's catalogue lookup and announcer queue -> the
// pack's own `EvaNullDirective_Brownout*` takes. The AudioContext is a fake that records what plays; `player.log` is the QA surface (`window.__game.app.audio.log`).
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

const ctx = (viewer: number): CueContext => ({ viewer, ownerOf: () => undefined, kindsOf: () => undefined, templateOf: () => undefined, posOf: () => undefined, relation: () => 'enemies' });
const tier = (player: number, previous: 0 | 1 | 2 | 3, t: 0 | 1 | 2 | 3): SimEvent => ({ type: 'brownoutTierChanged', tick: 1, player, tier: t, previous });
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const played = (p: AudioPlayer): string[] => p.log.filter((l) => !l.startsWith('music'));
const VOICE = 'pack:u2050-audio/audio/voice/EvaNullDirective_';

describe('Null Directive brown-out tier lines', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('each rising edge and the recovery play their own take for the local player', async () => {
    const p = player('NullDirective', true);
    await p.play(cuesFor([tier(1, 1, 2)], ctx(1)), 1000);
    await flush();
    await p.play(cuesFor([tier(1, 2, 3)], ctx(1)), 1100);
    await flush();
    await p.play(cuesFor([tier(1, 3, 0)], ctx(1)), 1200);
    await flush();
    expect(played(p)).toEqual([
      `eva.brownoutTier2 ${VOICE}BrownoutTier2_1.ogg`,
      `eva.brownoutTier3 ${VOICE}BrownoutTier3_1.ogg`,
      `eva.brownoutRecovered ${VOICE}BrownoutRecovered_1.ogg`,
    ]);
  });

  it('an opponent\'s tiers play nothing, even with stand-ins on', async () => {
    const p = player('NullDirective', true);
    await p.play(cuesFor([tier(2, 1, 2), tier(2, 2, 3), tier(2, 3, 0)], ctx(1)), 1000);
    await flush();
    expect(played(p)).toEqual([]);
  });

  it('the announcer refuses the same line again inside 10 s, and accepts it after', async () => {
    const p = player('NullDirective', false);
    await p.play(cuesFor([tier(1, 1, 3)], ctx(1)), 1000);
    await flush();
    await p.play(cuesFor([tier(1, 2, 3)], ctx(1)), 5000);
    await flush();
    expect(played(p)).toHaveLength(1);
    await p.play(cuesFor([tier(1, 2, 3)], ctx(1)), 11001);
    await flush();
    expect(played(p)).toHaveLength(2);
  });

  it('the other sides have no such line, so they stay silent (and a stand-in tone is never played in its place)', async () => {
    for (const side of ['Argent', 'Kiln', 'Fray']) {
      const p = player(side, true);
      await p.play(cuesFor([tier(1, 1, 3)], ctx(1)), 1000);
      await flush();
      expect(played(p), side).toEqual([]);
    }
  });

  it('a catalogue without the skin marker (the Zero Hour game) plays none of it', async () => {
    const p = player('NullDirective', true, false);
    await p.play(cuesFor([tier(1, 1, 3)], ctx(1)), 1000);
    await flush();
    expect(played(p)).toEqual([]);
  });
});
