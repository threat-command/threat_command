// Generated stand-in music for the screens whose skin has no track yet (the 2050 pack carries none): a quiet, loopable pad per screen, built in code from sine partials, so there is
// no third-party material and nothing to license (docs/licensing.md). It exists so the whole path (screen -> track -> <audio> element -> loop, fade, volume) runs and can be checked
// before any music is composed; the skin's own `Music<Screen>` events replace it the moment the catalogue names them. Deterministic: the same screen gives the same bytes.
import type { MusicState } from '@threat-command/client/audio/realCatalog';

/** The chord (Hz) and slow pulse (cycles per loop) of a screen's pad. The loop length is a whole number of every partial's cycles, so it joins without a click. */
const PADS: Readonly<Record<MusicState, { notes: readonly number[]; pulses: number }>> = {
  menu: { notes: [110, 164.8, 220, 277.2], pulses: 2 },
  setup: { notes: [98, 146.8, 196, 246.9], pulses: 3 },
  game: { notes: [73.4, 110, 146.8, 174.6], pulses: 4 },
  score: { notes: [130.8, 196, 261.6, 329.6], pulses: 2 },
  victory: { notes: [130.8, 164.8, 196, 261.6], pulses: 2 },
  defeat: { notes: [87.3, 103.8, 130.8, 155.6], pulses: 2 },
};

export const STAND_IN_MUSIC_SECONDS = 8;

/** A 16-bit mono PCM WAV of the screen's loop. */
export function standInMusicWav(state: MusicState, rate = 22050): Uint8Array {
  const pad = PADS[state];
  const n = rate * STAND_IN_MUSIC_SECONDS;
  const pcm = new Int16Array(n);
  // round each partial to a whole number of cycles over the loop
  const partials = pad.notes.map((f) => Math.max(1, Math.round(f * STAND_IN_MUSIC_SECONDS)) / STAND_IN_MUSIC_SECONDS);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;
    partials.forEach((f, k) => { v += Math.sin(2 * Math.PI * f * t + k) * (0.22 / (1 + k * 0.5)); });
    // a slow swell, whole cycles per loop
    const swell = 0.75 + 0.25 * Math.sin((2 * Math.PI * pad.pulses * t) / STAND_IN_MUSIC_SECONDS);
    pcm[i] = Math.round(Math.max(-1, Math.min(1, v * swell)) * 0.5 * 32767);
  }
  const out = new Uint8Array(44 + pcm.length * 2);
  const dv = new DataView(out.buffer);
  const tag = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  tag(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, pcm[i] as number, true);
  return out;
}
