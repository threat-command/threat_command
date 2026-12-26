// The 2050 audio pack (`content/packs/u2050-audio`, built by `tools/audio/pack.py`: the voices, the unmanned units' synth voices and the weapon, hit and death
// sounds, all licence-clean, docs/licensing.md). Bundled by Vite as asset URLs like the other 2050 packs, so the 2050 game plays it without any data
// endpoint. The Zero Hour game never plays it (`audioCatalogFor`).
import { catalogFromAudio } from '@threat-command/client/audio/realCatalog';
import type { SoundCatalog } from '@threat-command/client/audio/realCatalog';
import { validateAudioEvents } from '@threat-command/packs';
import type { AudioEventsV0 } from '@threat-command/packs';

/** The pack's directory name: the `pack:<dir>/` file root its catalogue gives every file. */
export const SKIN_AUDIO_DIR = 'u2050-audio';

const DIR = '../../../../content/packs/u2050-audio/';
const FILES = import.meta.glob('../../../../content/packs/u2050-audio/**/*', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>;

/** The URL of a file of the pack (`audio/voice/SabreVoiceSelect_1.ogg`), or null when the pack has no such file. */
export async function skinAudioUrl(path: string): Promise<string | null> {
  const load = FILES[DIR + path];
  return load === undefined ? null : load();
}

/** The pack's `gen.audio/0` catalogue, validated; null when the pack is not in this build. Throws on an invalid document. */
export async function loadSkinAudioDoc(fetchImpl: typeof fetch = fetch): Promise<AudioEventsV0 | null> {
  const url = await skinAudioUrl('audio/events.json');
  if (url === null) return null;
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const v = validateAudioEvents(await res.json());
  if (!v.ok) throw new Error(v.errors.slice(0, 3).map((x) => `${x.path} ${x.message}`).join('; '));
  return v.value ?? null;
}

/** The bytes of a catalogue file named `pack:u2050-audio/<path>`; null for a file of another root. */
export async function readSkinAudioFile(file: string, root: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array | null> {
  const prefix = `${root}${SKIN_AUDIO_DIR}/`;
  if (!file.startsWith(prefix)) return null;
  const url = await skinAudioUrl(file.slice(prefix.length));
  if (url === null) throw new Error(`no skin sample ${file}`);
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`no skin sample ${file} (HTTP ${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * The sound lookup a game plays: the 2050 game's own pack (its files under `pack:u2050-audio/`), else the install's catalogue alone. Never the two layered:
 * the Zero Hour game keeps Zero Hour's sounds (solar.io, 2026-10-22: "zero hour should always remain with zero hour sounds").
 */
export function audioCatalogFor(install: AudioEventsV0 | null, skin2050: AudioEventsV0 | null, side: string | null): SoundCatalog | null {
  if (skin2050 !== null) return catalogFromAudio(skin2050, side, { fileRoot: `pack:${SKIN_AUDIO_DIR}/` });
  return install === null ? null : catalogFromAudio(install, side);
}
