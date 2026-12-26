// The skin audio step (plan 7.3 item 6, spec docs/formats/audio.md): `audio/events.json` from the install's sound INIs and the sample files they play.
//
//   Data/INI/SoundEffects.ini, Voice.ini   AudioEvent blocks  (unit voices, weapons, ambience), each on top of `DefaultSoundEffect` (Default/SoundEffects.ini)
//   Data/INI/Speech.ini                    DialogEvent blocks (one streamed file each, on top of `DefaultDialog`); only those an EvaEvent names are kept
//   Data/INI/Eva.ini                       EvaEvent blocks (announcer lines per side)
//   Data/INI/MiscAudio.ini                 situation to event name (radar online, unit promoted ...)
//
// Samples: `Data/Audio/Sounds/<name>.wav` (a language folder of the same name wins, `AudioEventRTS::adjustForLocalization`) and `Data/Audio/Speech/<file>`;
// written as `audio/sounds/<name>.wav` and `audio/speech/<file>`. 16-bit and 8-bit PCM are copied byte for byte; IMA ADPCM (about 40 percent of the stock
// install) is decoded to 16-bit PCM; anything else is reported and left out of its event. Music (`MusicTrack`, MP3) is not imported.
import { blocks, field } from '@threat-command/formats';
import type { IniBlock, IniDocument, Vfs } from '@threat-command/formats';
import type { AudioControlV0, AudioEventsV0, AudioEventV0, AudioMiscV0, AudioPriorityV0, AudioTypeV0, EvaEventV0 } from '@threat-command/packs';
import { AUDIO_CONTROLS, AUDIO_PRIORITIES, AUDIO_TYPES, formatIssues, validateAudioEvents } from '@threat-command/packs';
import { applyBitList } from '../../ini/conditions';
import { readIni } from '../../ini/iniFiles';
import { WavError, toPlayableWav } from './wav';

export const AUDIO_EVENTS_PATH = 'audio/events.json';

const SOUND_FILES = ['data/ini/default/soundeffects.ini', 'data/ini/soundeffects.ini', 'data/ini/default/voice.ini', 'data/ini/voice.ini'];
const SPEECH_FILES = ['data/ini/default/speech.ini', 'data/ini/speech.ini'];

/** True when the install has the sound INIs (a synthetic install without them gets no audio document). */
export const hasAudioIni = (vfs: Vfs): boolean => SOUND_FILES.some((p) => vfs.get(p) !== undefined);

export interface AudioStepResult {
  events: AudioEventsV0;
  totals: {
    audioEvents: number; audioEva: number; audioMisc: number; audioDialogs: number;
    audioSamples: number; audioSamplesCopied: number; audioSamplesDecoded: number; audioSamplesMissing: number; audioSamplesUnsupported: number; audioBytes: number;
  };
  /** Sample names with no file in the install, and files in a format the step cannot play, with what referenced them first. */
  problems: { missing: string[]; unsupported: string[] };
}

const lower = (s: string): string => s.toLowerCase();
const byId = (a: { id: string }, b: { id: string }): number => (lower(a.id) < lower(b.id) ? -1 : lower(a.id) > lower(b.id) ? 1 : 0);
const num = (s: string | undefined, def: number): number => {
  if (s === undefined) return def;
  const v = Number.parseFloat(s.replace(/%$/, ''));
  return Number.isFinite(v) ? v : def;
};
const int = (s: string | undefined, def: number): number => Math.trunc(num(s, def));

/** An event before its sample names become pack paths. */
interface RawEvent extends Omit<AudioEventV0, 'files' | 'filesMorning' | 'filesEvening' | 'filesNight' | 'attack' | 'decay'> {
  sounds: string[]; morning: string[]; evening: string[]; night: string[]; attackNames: string[]; decayNames: string[];
}

const DEFAULT_RAW: Omit<RawEvent, 'id' | 'kind'> = {
  sounds: [], morning: [], evening: [], night: [], attackNames: [], decayNames: [],
  volume: 0, minVolume: 0, volumeShift: 0, pitchShift: [0, 0], delayMs: [0, 0], limit: 0, loopCount: 0, priority: 'normal', control: [], type: [],
  minRange: 0, maxRange: 0, lowPassCutoff: 0,
};

/** `RadarNotifyOnlineSound` to `radarNotifyOnlineSound`; a leading acronym goes down whole (`GUIClickSound` to `guiClickSound`). */
export function lowerCamel(key: string): string {
  const acronym = /^([A-Z]+)(?=[A-Z][a-z])/.exec(key);
  return acronym ? acronym[1]!.toLowerCase() + key.slice(acronym[1]!.length) : key.charAt(0).toLowerCase() + key.slice(1);
}

const words = (f: { values: readonly string[] } | undefined): string[] => (f === undefined ? [] : f.values.filter((v) => v !== ''));

/** One `AudioEvent` / `DialogEvent` block applied on top of `base` (the block's own keys replace the inherited ones). */
function readEvent(b: IniBlock, kind: 'sound' | 'dialog', base: RawEvent | undefined): RawEvent {
  const e: RawEvent = {
    ...(base ?? DEFAULT_RAW), id: b.args[0] ?? '', kind,
    sounds: [...(base?.sounds ?? [])], morning: [...(base?.morning ?? [])], evening: [...(base?.evening ?? [])], night: [...(base?.night ?? [])],
    attackNames: [...(base?.attackNames ?? [])], decayNames: [...(base?.decayNames ?? [])],
    pitchShift: [...(base?.pitchShift ?? [0, 0])] as [number, number], delayMs: [...(base?.delayMs ?? [0, 0])] as [number, number],
    control: [...(base?.control ?? [])], type: [...(base?.type ?? [])],
  };
  const set = (key: string, fn: (v: readonly string[]) => void): void => {
    const f = field(b, key);
    if (f !== undefined) fn(f.values);
  };
  set('Volume', (v) => { e.volume = num(v[0], e.volume); });
  set('MinVolume', (v) => { e.minVolume = num(v[0], e.minVolume); });
  set('VolumeShift', (v) => { e.volumeShift = num(v[0], e.volumeShift); });
  set('PitchShift', (v) => { e.pitchShift = [num(v[0], 0), num(v[1], 0)]; });
  set('Delay', (v) => { e.delayMs = [int(v[0], 0), int(v[1], 0)]; });
  set('Limit', (v) => { e.limit = int(v[0], e.limit); });
  set('LoopCount', (v) => { e.loopCount = int(v[0], e.loopCount); });
  set('MinRange', (v) => { e.minRange = num(v[0], e.minRange); });
  set('MaxRange', (v) => { e.maxRange = num(v[0], e.maxRange); });
  set('LowPassCutoff', (v) => { e.lowPassCutoff = num(v[0], e.lowPassCutoff); });
  set('Priority', (v) => {
    const p = (v[0] ?? '').toLowerCase();
    if ((AUDIO_PRIORITIES as readonly string[]).includes(p)) e.priority = p as AudioPriorityV0;
  });
  set('Control', (v) => { e.control = applyBitList(e.control.map((x) => x.toUpperCase()), v, AUDIO_CONTROLS.map((x) => x.toUpperCase())).names.map(lower) as AudioControlV0[]; });
  set('Type', (v) => { e.type = applyBitList(e.type.map((x) => x.toUpperCase()), v, AUDIO_TYPES.map((x) => x.toUpperCase())).names.map(lower) as AudioTypeV0[]; });
  set('Sounds', (v) => { e.sounds = v.filter((x) => x !== ''); });
  set('SoundsMorning', (v) => { e.morning = v.filter((x) => x !== ''); });
  set('SoundsEvening', (v) => { e.evening = v.filter((x) => x !== ''); });
  set('SoundsNight', (v) => { e.night = v.filter((x) => x !== ''); });
  set('Attack', (v) => { e.attackNames = v.filter((x) => x !== ''); });
  set('Decay', (v) => { e.decayNames = v.filter((x) => x !== ''); });
  // a dialog's one streamed file
  const file = field(b, 'Filename')?.values[0];
  if (kind === 'dialog' && file !== undefined) e.sounds = [file];
  return e;
}

const docs = async (vfs: Vfs, paths: readonly string[]): Promise<IniDocument[]> => (await Promise.all(paths.map((p) => readIni(vfs, p)))).filter((d): d is IniDocument => d !== undefined);

/** The INI side of the step, separate from the sample files so it can be tested on text alone. */
export function readAudioIni(sound: readonly IniDocument[], speech: readonly IniDocument[], eva: IniDocument | undefined, misc: IniDocument | undefined): {
  sounds: RawEvent[]; dialogs: Map<string, RawEvent>; eva: EvaEventV0[]; misc: AudioMiscV0[];
} {
  const byName = new Map<string, RawEvent>();
  for (const d of sound) {
    for (const b of d.blocks) {
      if (b.type.toLowerCase() !== 'audioevent') continue;
      const name = b.args[0] ?? '';
      const base = byName.get(lower('DefaultSoundEffect')) ?? undefined;
      byName.set(lower(name), readEvent(b, 'sound', base));
    }
  }
  const dialogs = new Map<string, RawEvent>();
  for (const d of speech) {
    for (const b of d.blocks) {
      if (b.type.toLowerCase() !== 'dialogevent') continue;
      dialogs.set(lower(b.args[0] ?? ''), readEvent(b, 'dialog', dialogs.get(lower('DefaultDialog'))));
    }
  }
  const evaEvents: EvaEventV0[] = [];
  for (const b of eva?.blocks ?? []) {
    if (b.type.toLowerCase() !== 'evaevent') continue;
    evaEvents.push({
      id: b.args[0] ?? '',
      priority: int(field(b, 'Priority')?.values[0], 1),
      timeBetweenChecksMs: int(field(b, 'TimeBetweenChecksMS')?.values[0], 0),
      expirationTimeMs: int(field(b, 'ExpirationTimeMS')?.values[0], 0),
      sideSounds: blocks(b, 'SideSounds').map((s) => ({ side: field(s, 'Side')?.values[0] ?? '', sounds: words(field(s, 'Sounds')) })).filter((s) => s.side !== ''),
    });
  }
  const miscOut: AudioMiscV0[] = [];
  for (const b of misc?.blocks ?? []) {
    if (b.type.toLowerCase() !== 'miscaudio') continue;
    for (const f of b.entries) {
      if (f.kind !== 'field') continue;
      miscOut.push({ key: lowerCamel(f.key), event: f.values[0] ?? '' });
    }
  }
  const isTemplate = (id: string): boolean => /^default(soundeffect|dialog|musictrack)$/i.test(id);
  return { sounds: [...byName.values()].filter((e) => !isTemplate(e.id)), dialogs, eva: evaEvents.sort(byId), misc: miscOut };
}

export interface BuildAudioOptions {
  /**
   * Leave the samples in the install: an event lists a file when the install has it, and nothing is read or converted until `readAudioSample` asks (the browser plays a few
   * dozen of 3,931 files in a game). `writeSample` is not called and the sample totals stay 0; a file in an unplayable format is found out when it is read.
   */
  deferSamples?: boolean;
}

/** The install file a pack sample path (`audio/sounds/x.wav`, `audio/speech/x.wav`) comes from, or undefined when the install has none. */
function sampleSource(vfs: Vfs, lang: string, packPath: string): string | undefined {
  const m = /^audio\/(sounds|speech)\/(.+)$/.exec(packPath);
  if (m === null) return undefined;
  const folder = `data/audio/${m[1]}`;
  const file = (m[2] as string).toLowerCase();
  return [`${folder}/${lang.toLowerCase()}/${file}`, `${folder}/${file}`].find((p) => vfs.get(p) !== undefined);
}

/** One sample of a deferred import as a playable 16-bit WAV (IMA ADPCM decoded), or null when the install lacks it or it is in a format the step cannot play. */
export async function readAudioSample(vfs: Vfs, language: string, packPath: string): Promise<Uint8Array | null> {
  const source = sampleSource(vfs, language, packPath);
  if (source === undefined) return null;
  try {
    return toPlayableWav(await vfs.read(source)).bytes;
  } catch (e) {
    if (e instanceof WavError) return null;
    throw e;
  }
}

export async function buildAudio(vfs: Vfs, language: string, writeSample: (path: string, bytes: Uint8Array) => Promise<void>, options: BuildAudioOptions = {}): Promise<AudioStepResult> {
  const lang = language.toLowerCase();
  const ini = readAudioIni(await docs(vfs, SOUND_FILES), await docs(vfs, SPEECH_FILES), await readIni(vfs, 'data/ini/eva.ini'), await readIni(vfs, 'data/ini/miscaudio.ini'));

  // the dialogs an EvaEvent names are kept
  const dialogNames = new Set(ini.eva.flatMap((e) => e.sideSounds.flatMap((s) => s.sounds)).map(lower));
  // and the `Eva<Side>_*` lines MultiplayerScripts.scb plays directly with SPEECH_PLAY (EvaUSA_Victory, EvaChina_Defeat ...), which no EvaEvent names
  const dialogs = [...ini.dialogs.values()].filter((d) => (dialogNames.has(lower(d.id)) || /^(eva(usa|china|gla)_(victory|defeat)|ui_allcheersound)$/i.test(d.id)) && !/^default/i.test(d.id));
  const all: RawEvent[] = [...ini.sounds, ...dialogs];

  const totals: AudioStepResult['totals'] = {
    audioEvents: 0, audioEva: 0, audioMisc: 0, audioDialogs: dialogs.length, audioSamples: 0, audioSamplesCopied: 0, audioSamplesDecoded: 0, audioSamplesMissing: 0, audioSamplesUnsupported: 0, audioBytes: 0,
  };
  const problems: AudioStepResult['problems'] = { missing: [], unsupported: [] };
  const done = new Map<string, string | null>(); // pack path -> the path, or null when the file cannot be used

  const sample = async (name: string, dialog: boolean, owner: string): Promise<string | null> => {
    const file = dialog ? name : `${name}.wav`;
    const out = `audio/${dialog ? 'speech' : 'sounds'}/${file.toLowerCase()}`;
    const known = done.get(out);
    if (known !== undefined) return known;
    const folder = dialog ? 'data/audio/speech' : 'data/audio/sounds';
    const source = [`${folder}/${lang}/${file.toLowerCase()}`, `${folder}/${file.toLowerCase()}`].find((p) => vfs.get(p) !== undefined);
    if (source === undefined) {
      totals.audioSamplesMissing++;
      problems.missing.push(`${file} (${owner})`);
      done.set(out, null);
      return null;
    }
    if (options.deferSamples === true) {
      done.set(out, out);
      return out;
    }
    try {
      const raw = await vfs.read(source);
      const play = toPlayableWav(raw);
      await writeSample(out, play.bytes);
      totals.audioSamples++;
      totals.audioBytes += play.bytes.length;
      if (play.decoded) totals.audioSamplesDecoded++;
      else totals.audioSamplesCopied++;
      done.set(out, out);
      return out;
    } catch (e) {
      if (!(e instanceof WavError)) throw e;
      totals.audioSamplesUnsupported++;
      problems.unsupported.push(`${source}: ${e.message} (${owner})`);
      done.set(out, null);
      return null;
    }
  };
  const resolve = async (names: readonly string[], dialog: boolean, owner: string): Promise<string[]> => {
    const out: string[] = [];
    for (const n of names) {
      const p = await sample(n, dialog, owner);
      if (p !== null) out.push(p);
    }
    return out;
  };

  const events: AudioEventV0[] = [];
  for (const e of all) {
    const dialog = e.kind === 'dialog';
    const { sounds, morning, evening, night, attackNames, decayNames, ...rest } = e;
    events.push({
      ...rest,
      files: await resolve(sounds, dialog, e.id),
      filesMorning: await resolve(morning, false, e.id),
      filesEvening: await resolve(evening, false, e.id),
      filesNight: await resolve(night, false, e.id),
      attack: await resolve(attackNames, false, e.id),
      decay: await resolve(decayNames, false, e.id),
    });
  }
  events.sort(byId);
  const doc: AudioEventsV0 = { schema: 'gen.audio/0', events, eva: ini.eva, misc: ini.misc };
  const check = validateAudioEvents(doc);
  if (!check.ok) throw new Error(`zh-skin/${AUDIO_EVENTS_PATH} is invalid:\n${formatIssues(check.errors)}`);
  totals.audioEvents = events.length;
  totals.audioEva = ini.eva.length;
  totals.audioMisc = ini.misc.length;
  return { events: doc, totals, problems };
}
